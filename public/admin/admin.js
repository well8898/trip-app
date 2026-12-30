// 출장 여비 — 담당자 화면: 출장 만들기(명단 붙여넣기·지난 출장 복사), 제출 현황·처리, 직원 명단, 유류대
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from '../app/config.js?v=202612301148';
import { RULES, TRANSPORTS, LODGING_TYPES, ABROAD, isMove, normBank } from '../app/rules.js?v=202612301148';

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


// 청구서 PDF를 '출장명_사번_이름_날짜.pdf' 이름으로 받기 (모두 받기와 같은 이름)
async function savePdf(url, name) {
  try {
    const r = await fetch(url); if (!r.ok) throw new Error();
    const u = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = u; a.download = name || '청구서.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch (_) { window.open(url, '_blank'); }
}
async function api(action, body = {}) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY,
    ...(data.session ? { Authorization: 'Bearer ' + data.session.access_token } : {}) }, body: JSON.stringify({ action, ...body }) });
  const j = await res.json().catch(() => ({ error: '서버 응답을 읽지 못했습니다.' }));
  if (!res.ok || j.error) throw new Error(j.error || '서버 오류 ' + res.status);
  return j;
}
const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message); return null; } };

const S = { groups: [], grpMatch: [], grpName: '', tab: 'trips', peopleT: '전체', me: null, branches: [], emps: [], trips: [], sel: null, detail: null, form: null, staffQ: '', staffF: '가입', tripF: '진행 중', tripQ: '', peopleF: '전체', imp: null, impText: '' };
const blocking = fl => (fl || []).filter(x => !String(x).startsWith('참고:'));   // '참고:'는 확인을 막지 않음
const carWait = cl => (cl.flags || []).includes('자가용 실비 · 사유 판단');
// 자가용: 직원이 적은 사유 + 구간별 실비 vs 서버가 찾은 같은 구간 열차·버스 요금 (직원에게는 안 보임)
const carRows = cl => (cl.rows || []).map((r, i) => ({ r, i })).filter(({ r }) => r.transport === '자차' && r.km > 0 && r.carFare != null);
const BASE_KO = { KTX: '열차', 버스: '버스', 없음: '대중교통 없음', 담당자: '담당자 입력', 직원: '직원 입력' };
const CAR_RAIL = '자가용 승용차를 이용하여 공무로 출장하는 경우';
function carBox(cl, name) {
  const self = cl.fare_reason === CAR_RAIL;   // 사유 없음: 직원이 대중교통 요금으로 청구 (담당자는 요금만 확인)
  const cr = carRows(cl); if (!cr.length || !(self || /^[1-5]\./.test(String(cl.fare_reason || '')))) return '';
  const open = cl.status === '제출' && !self, cur = cl.car_decision;
  const has = r => r.baseKind && r.baseKind !== '없음' && r.baseFare > 0;
  const actual = cr.reduce((a, { r }) => a + r.carFare, 0);
  const miss = cr.filter(({ r }) => !r.baseKind);
  const rail = cr.reduce((a, { r }) => a + (has(r) ? Math.min(r.carFare, r.baseFare) : r.baseKind === '없음' ? r.carFare : 0), 0);
  const cell = ({ r, i }) => r.baseKind ? `${r.baseKind === '없음' ? '대중교통 없음' : won(r.baseFare) + '원'}<br><span class="k">${esc(r.baseInfo || BASE_KO[r.baseKind] || '')}</span>`
    : `<span class="badge b-due">못 찾음</span>${open ? ` <input class="in r" data-cfare="${i}" inputmode="numeric" placeholder="요금 직접 입력" style="width:120px;padding:4px 8px;font-size:13.5px">` : ''}`;
  return `<div class="carcmp2"><b style="font-size:15.5px">자가용 이용 사유${!cur && open ? ' · 판단 필요' : ''}</b>
    <div><b>${esc(self ? cl.fare_reason + ' — 직원이 철도·버스 운임으로 청구' : cl.fare_reason)}</b></div>
    ${self ? '<div class="said">직원이 넣은 요금이 같은 날 같은 구간 KTX·기차(일반실)나 버스 요금과 맞는지 확인해 주세요. 자동 조회 요금이 더 적으면 그 금액으로 계산됐어요.</div>' : `<div class="said">직원이 적은 내용: “${esc(cl.fare_reason_detail || '(없음)')}”</div>`}
    <div class="scroll"><table><tr><th>구간</th><th class="n">자가용 실비</th><th class="n">같은 구간 대중교통 (자동 조회)</th></tr>
    ${cr.map(x => `<tr><td>${md(x.r.date)} ${esc(x.r.origin)} → ${esc(x.r.destination)}</td><td class="n">${won(x.r.carFare)}원</td><td class="n">${cell(x)}</td></tr>`).join('')}
    <tr><td><b>합계</b></td><td class="n"><b>${won(actual)}원</b></td><td class="n"><b>${won(rail)}원${miss.length ? ' + 입력' : ''}</b></td></tr></table></div>
    ${cur ? `<div><span class="badge ${cur === 'rail' ? 'b-due' : 'b-ok'}">현재: ${cur === 'rail' ? '사유 불인정 · 열차·버스 요금으로 지급' : '사유 인정 · 실비 지급'}</span></div>` : ''}
    ${open ? `<div class="acts">${cur !== 'actual' ? `<button type="button" class="btn sm" data-car="actual" data-cid="${cl.id}" data-name="${esc(name)}" data-amt="${actual}">사유 인정 · 실비 지급 (${won(actual)}원)</button>` : ''}
      ${cur !== 'rail' ? `<button type="button" class="btn line sm" style="color:var(--bad);border-color:var(--bad)" data-car="rail" data-cid="${cl.id}" data-name="${esc(name)}" data-amt="${rail}">사유 불인정 · 열차·버스 요금으로 지급</button>` : ''}</div>` : ''}
    <div class="k">${self ? '지급액은 대중교통 요금과 자가용 실비 중 적은 금액이에요. 요금이 틀리면 [내용 수정]이나 보완요청으로 고쳐 주세요.' : '직원 화면에는 열차·버스 요금이 보이지 않아요. 실비가 더 적은 구간은 실비로 지급해요.'}</div></div>`;
}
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
  return `<div class="k">대상자 <b>${ok}</b>명${amb ? ` · 같은 이름 <b>${amb}</b>건(골라 주세요)` : ''}${miss ? ` · 명단에 없음 <b>${miss}</b>건` : ''}</div>
    <ul class="mlist">${list.map((x, i) => !x.hits.length ? `<li class="miss">${esc(x.raw)} <span class="r k">직원 명단에 없음</span><button type="button" class="lk2 bad" data-unpick="${where}" data-i="${i}">제외</button></li>`
      : x.hits.length > 1 ? `<li class="${x.pick ? '' : 'amb'}">${esc(x.key)} <select class="r" data-pick="${where}" data-i="${i}"><option value="">누구인가요?</option>${x.hits.map(h => `<option value="${esc(h.emp_no)}" ${x.pick === h.emp_no ? 'selected' : ''}>${esc(h.branch || '소속 없음')} · ${esc(h.emp_no)}</option>`).join('')}</select><button type="button" class="lk2 bad" data-unpick="${where}" data-i="${i}">제외</button></li>`
      : `<li><b>${esc(x.hits[0].name)}</b> <span class="k">${esc(x.hits[0].branch || '소속 없음')} · ${esc(x.hits[0].emp_no)}</span><button type="button" class="lk2 bad r" data-unpick="${where}" data-i="${i}">제외</button></li>`).join('')}</ul>`;
};

// ── 대상자 고르기: 이름·사번으로 찾아 추가, × 로 제외 ──
const pickList = where => where === 'form' ? S.form.match : where === 'grp' ? S.grpMatch : S.dlgMatch;
const pickBox = where => where === 'form' ? 'matchBox' : where === 'grp' ? 'grpMatch' : 'dlgMatch';
// 대상자 묶음: 저장된 명단을 고르면 대상자에 더함 (퇴직·제외된 사람은 '명단에 없음'으로)
const groupBar = where => S.groups.length ? `<div class="acts" style="margin-bottom:6px"><select class="in" data-grp="${where}" style="flex:1"><option value="">저장된 대상자 묶음 불러오기</option>${S.groups.map(g => `<option value="${g.id}">${esc(g.name)} (${g.members.length}명)</option>`).join('')}</select></div>` : '';
function groupLoad(where, id) {
  const g = S.groups.find(x => x.id === id), list = pickList(where); if (!g) return;
  let n = 0;
  g.members.forEach(no => {
    if (list.some(x => x.pick === no)) return;
    const e = S.emps.find(x => x.emp_no === no);
    if (e && e.active) { list.push({ raw: e.name, key: e.name, hits: [e], pick: no }); n++; } else list.push({ raw: (e ? e.name + ' ' : '') + no + (e ? ' (퇴직·제외)' : ''), key: no, hits: [], pick: null });
  });
  pickRefresh(where); toast(`'${g.name}'에서 ${n}명을 더했어요`);
}
const pickerHtml = (where, list) => `${where === 'grp' ? '' : groupBar(where)}<div class="acts" style="margin-bottom:6px"><label class="btn line sm">엑셀로 대상자 넣기 (이름·사번)<input type="file" data-memfile="${where}" accept=".xlsx,.xls,.csv" class="sr"></label><span class="k">사번 칸이 있으면 사번으로, 없으면 이름(소속)으로 맞춰요</span></div><div class="picker"><input class="in" id="pk_${where}" placeholder="이름 또는 사번을 입력하세요" autocomplete="off" enterkeyhint="done">
  <ul class="sugg" id="sg_${where}" hidden></ul></div>
  <div id="${pickBox(where)}">${matchHtml(list, where)}</div>`;
function suggest(q, list) {
  const qs = q.replace(/\s/g, ''); if (!qs) return [];
  const taken = new Set(list.map(x => x.pick).filter(Boolean));
  return S.emps.filter(e => e.active && !taken.has(e.emp_no) && (e.emp_no.startsWith(qs) || e.name.includes(qs)))
    .sort((a, b) => (b.name === qs) - (a.name === qs) || a.name.localeCompare(b.name, 'ko')).slice(0, 8);
}
function pickRefresh(where, q = '') {
  const list = pickList(where), sg = $('sg_' + where);
  $(pickBox(where)).innerHTML = matchHtml(list, where);
  const hits = suggest(q, list);
  sg.hidden = !q.trim();
  sg.innerHTML = hits.map(e => `<li><button type="button" data-add="${where}" data-no="${esc(e.emp_no)}"><b>${esc(e.name)}</b> <span class="k">${esc(e.branch || '소속 없음')} · ${esc(e.emp_no)}</span></button></li>`).join('')
    || `<li class="k" style="padding:8px 12px">찾는 직원이 없어요</li>`;
}
function pickAdd(where, empNo) {
  const e = S.emps.find(x => x.emp_no === empNo), list = pickList(where);
  if (!e || list.some(x => x.pick === empNo)) return;
  list.push({ raw: e.name, key: e.name, hits: [e], pick: e.emp_no });
  const inp = $('pk_' + where); inp.value = ''; pickRefresh(where); inp.focus();
}
document.addEventListener('input', e => {
  const t = e.target; if (!t.id?.startsWith('pk_')) return;
  const where = t.id.slice(3), list = pickList(where);
  if (/[\n,，;\t]/.test(t.value)) {   // 여러 명을 한꺼번에 붙여넣기
    matchPaste(t.value).forEach(x => { if (!x.pick || !list.some(y => y.pick === x.pick)) list.push(x); });
    t.value = '';
  }
  pickRefresh(where, t.value);
});
document.addEventListener('change', async e => { const t = e.target; if (t.dataset?.grp) { const v = t.value; t.value = ''; groupLoad(t.dataset.grp, v); }
  if (t.dataset?.memfile && t.files?.[0]) {
    const where = t.dataset.memfile, list = pickList(where);
    const keys = await run(() => readMembers(t.files[0])); t.value = ''; if (!keys) return;
    if (!keys.length) return toast('엑셀에서 이름이나 사번을 찾지 못했어요. 첫 줄에 "사번" 또는 "이름" 제목을 넣어 주세요.');
    const before = list.filter(x => x.pick).length;
    matchPaste(keys.join('\n')).forEach(x => { if (!x.pick || !list.some(y => y.pick === x.pick)) list.push(x); });
    pickRefresh(where);
    const miss = list.filter(x => !x.hits.length).length;
    return toast(`엑셀에서 ${list.filter(x => x.pick).length - before}명을 더했어요${miss ? ` · 명단에 없음 ${miss}건 확인` : ''}`);
  }
});
document.addEventListener('keydown', e => {
  const t = e.target; if (!t.id?.startsWith('pk_')) return;
  if (e.key === 'Enter') { e.preventDefault(); const b = $('sg_' + t.id.slice(3)).querySelector('[data-add]'); if (b) pickAdd(b.dataset.add, b.dataset.no); }
  if (e.key === 'Escape') { t.value = ''; pickRefresh(t.id.slice(3)); }
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-add]'); if (b) return pickAdd(b.dataset.add, b.dataset.no);
  const u = e.target.closest('[data-unpick]'); if (u) { pickList(u.dataset.unpick).splice(+u.dataset.i, 1); pickRefresh(u.dataset.unpick, $('pk_' + u.dataset.unpick)?.value || ''); }
});

// ══ 출장 탭 ══
function newForm(from) {
  const s = today();
  return { purpose: from?.purpose || '', destination: from?.destination || '진주본사', start: from ? '' : s, end: from ? '' : s,
    deadline: '', paste: '', match: [], copyFrom: from?.id || '',
    kind: from?.abroad ? '국외' : '국내', country: from?.abroad?.country || '', city: from?.abroad?.city || '', grade: from?.abroad?.grade || '', fx: '', rally: !!from?.rally };
}
function tripsTab() {
  const f = S.form || (S.form = newForm());
  const dl = days(f.start, f.end);
  const purposes = [...new Set(S.trips.map(t => t.purpose))];
  const name = f.purpose && f.start ? `${f.purpose}(${md(f.start).replace(/\(.\)/, '').replace('/', '.')}${f.end && f.end !== f.start ? '~' + md(f.end).replace(/\(.\)/, '').replace('/', '.') : ''})` : '';
  return `<div class="grid wide">${tripsList()}
  <section class="panel" aria-label="출장 만들기"><h2>출장 만들기</h2>
    <div class="acts"><select class="in" id="copySel" style="flex:1"><option value="">지난 출장 복사 (목적·출장지·대상자)</option>${S.trips.slice(0, 40).map(t => `<option value="${t.id}" ${f.copyFrom === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
    <label class="field"><span>출장 목적</span><input class="in" id="f_purpose" list="purposes" value="${esc(f.purpose)}" placeholder="예: 임단협 교섭 역량강화 워크숍"></label>
    <datalist id="purposes">${purposes.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
    <label class="field"><span>국내·국외</span><select class="in" id="f_kind" style="max-width:200px"><option ${f.kind === '국내' ? 'selected' : ''}>국내</option><option ${f.kind === '국외' ? 'selected' : ''}>국외</option></select></label>
    ${f.kind === '국외' ? abroadFields(f) : `<label class="field"><span>출장지 (기본 도착지)</span><input class="in" id="f_destination" list="dests" value="${esc(f.destination)}"></label>
      <label class="agree"><input type="checkbox" id="f_rally" ${f.rally ? 'checked' : ''}><span><b>집회 출장</b> — 집회 장소와 상관없이 근무지외 여비(일비·식비)로 지급 (사무규칙 제46조②). 직원 앱에서 구분을 고르지 않아요.</span></label>`}
    <datalist id="dests">${S.branches.map(b => `<option value="${esc(b.name)}">`).join('')}</datalist>
    <div class="row2"><label class="field"><span>시작일</span><input class="in" type="date" id="f_start" value="${esc(f.start)}"></label>
      <label class="field"><span>종료일</span><input class="in" type="date" id="f_end" value="${esc(f.end)}" min="${esc(f.start)}"></label></div>
    <label class="field"><span>청구 마감일 (비우면 종료일 + 14일 — 여비규정 제6조② 2주)</span><input class="in" type="date" id="f_deadline" value="${esc(f.deadline)}" style="max-width:200px"></label>
    <div class="field"><span>대상자 — 이름이나 사번을 입력하고 목록에서 고르세요. 여러 명을 쉼표로 붙여넣어도 돼요</span>
      ${pickerHtml('form', f.match)}</div>
    ${name ? `<div class="note ok">출장명: <b>${esc(name)}</b> (같은 이름이 있으면 뒤에 번호)</div>` : ''}
    <button type="button" class="btn" id="mkTrip">출장 만들기</button>
  </section></div>`;
}
// 국외 출장: 나라·도시·등급(별표3, 일반직 이하)·적용 환율
function abroadFields(f) {
  const G = ABROAD.GRADES[f.grade];
  return `<div class="row2"><label class="field"><span>나라</span><input class="in" id="f_country" value="${esc(f.country)}" placeholder="예: 일본"></label>
      <label class="field"><span>도시</span><input class="in" id="f_city" value="${esc(f.city)}" placeholder="예: 도쿄"></label></div>
    <div class="row2"><label class="field"><span>등급 (여비규정 별표3)</span><select class="in" id="f_grade"><option value="">고르세요</option>${Object.keys(ABROAD.GRADES).map(g => `<option ${f.grade === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
      <label class="field"><span>적용 환율 (원/달러)</span><input class="in r" id="f_fx" inputmode="decimal" value="${esc(f.fx)}" placeholder="예: 1,385.40"></label></div>
    <div class="note">${Object.entries(ABROAD.GRADE_EXAMPLES).map(([g, ex]) => `<b>${g}</b> ${esc(ex)}`).join('<br>')}<br>목록에 없는 나라는 수도가 가장 가까운 나라의 등급을 써요 (별표3 비고3).</div>
    ${G ? `<div class="note ok">일반직 이하 기준 · 일비 $${ABROAD.DAILY_USD} · 식비 $${G.meal} · 숙박 실비 1박 상한 $${G.lodging} (하루 기준)</div>` : ''}
    <p class="k" style="margin:0">환율은 출국일 매매기준율 등 조합에서 정한 기준으로 넣어 주세요. 직원 화면의 달러 금액이 이 환율로 원화가 돼요.</p>`;
}
function tripsList() {
  const q = S.tripQ.trim();
  const list = S.trips.filter(t => (S.tripF === '전체' || (S.tripF === '진행 중' ? !t.closed && !t.allPaid : S.tripF === '지급완료' ? t.allPaid : t.closed)) && (!q || t.name.includes(q) || t.destination.includes(q)));
  return `<section class="panel" aria-label="출장 목록"><h2>출장 목록</h2>
    <div class="acts">${['진행 중', '지급완료', '마감', '전체'].map(x => `<button type="button" class="chipb" data-tripf="${x}" aria-pressed="${S.tripF === x}">${x}</button>`).join('')}
      <input class="in" id="tripQ" placeholder="출장명·출장지로 찾기" value="${esc(S.tripQ)}" style="flex:1;min-width:140px"></div>
    ${(() => { const pk = (S.tpick || []).filter(id => S.trips.some(t => t.id === id)); return `<div class="acts"><span class="k" style="margin-right:auto">${pk.length ? `${pk.length}개 선택` : '체크해서 수정·삭제할 출장을 고르세요'}</span>
      <button type="button" class="btn line sm" id="tEdit" ${pk.length === 1 ? '' : 'disabled'}>수정</button>
      <button type="button" class="btn line sm dzb" id="tDel" ${pk.length ? '' : 'disabled'}>삭제${pk.length ? ` (${pk.length})` : ''}</button></div>`; })()}
    <div class="scroll"><table><tr><th style="width:36px"><input type="checkbox" id="tAll" aria-label="모두 선택" ${list.length && list.every(t => (S.tpick || []).includes(t.id)) ? 'checked' : ''}></th><th>출장</th><th>기간</th><th class="n">대상</th><th>제출 현황</th></tr>
      ${list.map(t => { const c = t.counts || {}; const sub = Object.values(c).reduce((a, b) => a + b, 0);
        return `<tr class="trow ${S.sel === t.id ? 'sel' : ''}" data-trip="${t.id}" tabindex="0"><td class="tck"><input type="checkbox" data-tpick="${t.id}" aria-label="${esc(t.name)} 선택" ${(S.tpick || []).includes(t.id) ? 'checked' : ''}></td><td><b>${esc(t.purpose)}</b><br><span class="k">${esc(t.destination)}${t.closed ? ' · 마감' : ' · 마감일 ' + md(t.deadline || addDays(t.end_date, 14))}</span>${!t.closed && (t.deadline || addDays(t.end_date, 14)) < today() ? ' <span class="badge b-bad">마감 경과</span>' : ''}</td>
          <td>${md(t.start_date)}${t.end_date !== t.start_date ? '~' + md(t.end_date) : ''}</td><td class="n">${t.members}</td>
          <td>${sub}/${t.members} 제출${c['보완요청'] ? ` <span class="badge b-bad">보완 ${c['보완요청']}</span>` : ''}${c['제출'] ? ` <span class="badge b-sub">확인 대기 ${c['제출']}</span>` : ''}</td></tr>`; }).join('') || `<tr><td colspan="5" class="k">${S.trips.length ? '조건에 맞는 출장이 없어요.' : '아직 출장이 없어요.'}</td></tr>`}
    </table></div>
  </section>`;
}
// 처음 제출한 날(한국 날짜)이 마감일보다 늦으면 '기한 후 제출'
const lateOf = (cl, dl) => { const at = (cl.history || []).find(h => h.what === '제출')?.at || cl.submitted_at; return !!at && new Date(new Date(at).getTime() + 9 * 3600e3).toISOString().slice(0, 10) > dl; };
// 교통별 보기: 청구의 이동 구간에 쓴 교통 (자가용이 먼저)
const T_ORDER = ['자차', '조합차량', 'KTX', '버스', '동승', '도보'];
const transOf = cl => T_ORDER.filter(t => (cl?.rows || []).some(r => r.transport === t && isMove(r)));
const curT = () => S.tab === 'review' ? (S.qT || '전체') : S.peopleT;
const tChip = t => `<span class="tt${t === '자차' ? ' car' : ''}">${esc(T_NAME[t] || t)}</span>`;
function detailTab() {
  const pick = `<div class="backbar"><button type="button" class="btn ghost sm" id="toList">‹ 출장 목록</button>
    <select class="in" id="detailSel" aria-label="다른 출장 보기"><option value="">출장 고르기</option>${S.trips.map(t => `<option value="${t.id}" ${S.sel === t.id ? 'selected' : ''}>${esc(t.name)}${t.closed ? ' · 마감' : t.allPaid ? ' · 지급완료' : ''}</option>`).join('')}</select></div>`;
  return pick + (S.detail ? detailHtml() : S.trips.length ? '<section class="panel"><p class="k">불러오는 중…</p></section>' : '<section class="panel"><p class="k">아직 만든 출장이 없어요. [출장] 탭에서 출장을 만들어 주세요.</p></section>');
}
function detailHtml() {
  const { trip: t, people } = S.detail;
  const n = people.length, stOf = p => p.claim?.status || '미제출', st = k => people.filter(p => stOf(p) === k).length;
  const c = { 확인완료: st('확인완료') + st('마감'), 보완요청: st('보완요청'), 제출: st('제출'), 미제출: st('미제출') };
  const pc = k => n ? (c[k] / n * 100) + '%' : '0';
  const dl = t.deadline || addDays(t.end_date, 14);
  const total = people.reduce((a, p) => a + (p.claim?.totals?.total || 0), 0);
  // 자동 검토: 확인 대기 중 표시가 없으면 '바로 확인 가능', 있으면 '확인 필요' (위로)
  const late = p => !!p.claim && lateOf(p.claim, dl), flagsOf = p => [...(p.claim?.flags || []), ...(late(p) ? ['기한 후 제출'] : [])];
  const clean = people.filter(p => p.claim?.status === '제출' && !blocking(flagsOf(p)).length);
  const need = p => p.claim?.status === '제출' && blocking(flagsOf(p)).length ? 0 : p.claim?.status === '제출' ? 1 : 2;
  const TF = S.peopleT, tOk = p => TF === '전체' || transOf(p.claim).includes(TF);
  const tCount = t => people.filter(p => p.claim && transOf(p.claim).includes(t)).length;
  const F = S.peopleF, shown = people.filter(tOk).filter(p => F === '전체' || (F === '확인 필요' ? need(p) === 0 : F === '확인완료' ? ['확인완료', '마감'].includes(stOf(p)) : stOf(p) === F)).sort((a, b) => need(a) - need(b));
  const hist = cl => (cl.history || []).map(h => `${new Date(h.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ${esc(h.what)}${h.byName ? ' (' + esc(h.byName) + ')' : ''}`).join('<br>');
  const rvN = people.filter(p => p.claim?.status === '제출' && tOk(p)).length, qN = clean.filter(tOk).length, lab = TF === '전체' ? '' : (T_NAME[TF] || TF) + ' ';
  const seg = (key, label, num, color) => `<button type="button" data-pf="${key}" aria-pressed="${F === key}" style="--c:${color}"><span class="lb">${label}</span><span class="num">${num}</span></button>`;
  return `<section class="panel" id="detail" aria-label="제출 현황">
    <div class="dhead"><div class="ttl"><h2>${esc(t.name)}</h2>
      <div class="meta">${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''}, ${esc(t.destination)}, 대상 ${n}명, 청구 마감 ${md(dl)}${t.closed ? ' (마감됨)' : ''}</div></div>
      <div class="acts">
        ${rvN ? `<button type="button" class="btn" id="rvStart">${lab}검토 시작 (${rvN}건)</button>` : ''}
        ${qN ? `<button type="button" class="btn line" id="quick">사진으로 빠르게 확인 (${qN}건)</button>` : ''}
        <details class="menu"><summary class="btn line" role="button">더보기</summary><div class="pop">
          ${c.미제출 && !t.closed ? `<button type="button" id="remind">미제출 ${c.미제출}명 알림 문구</button>` : ''}
          <button type="button" id="bulk">입금 목록 엑셀 (확인완료 ${c.확인완료 || 0}명)</button>
          ${n - c.미제출 ? '<button type="button" id="zip">PDF 모두 받기</button>' : ''}
          <hr>
          ${t.closed ? '' : '<button type="button" id="addMem">대상자 추가</button><button type="button" id="editTrip">마감일 변경</button>'}
          ${t.closed ? '<button type="button" id="reopen">마감 해제</button>' : '<button type="button" id="close">출장 마감</button>'}
          <hr><button type="button" class="dz" id="delTrip">출장 삭제</button>
        </div></details>
      </div></div>
    ${t.rally ? '<div class="note ok">집회 출장: 근무지외 여비(일비·식비)로 지급해요. (사무규칙 제46조②)</div>' : ''}
    ${t.abroad ? `<div class="note">국외 출장 ${esc(t.abroad.grade)} 등급(일반직 이하), 적용 환율 1달러 = ${Number(t.abroad.fx).toLocaleString('ko-KR')}원 <button type="button" class="lk2" id="fxEdit">환율 고치기</button></div>` : ''}
    <div class="ledger" role="group" aria-label="상태별로 보기">
      ${seg('미제출', '미제출', c.미제출, 'var(--muted)')}${seg('제출', '확인 대기', c.제출, 'var(--navy)')}${seg('보완요청', '보완요청', c.보완요청, 'var(--bad)')}${seg('확인완료', '확인완료', c.확인완료, 'var(--ok)')}
      <div class="tot"><span class="lb">청구 합계</span><span class="num">${won(total)}원</span></div></div>
    <div class="toolbar">
      <button type="button" class="chipb" data-pf="전체" aria-pressed="${F === '전체'}">전체 ${n}</button>
      <button type="button" class="chipb" data-pf="확인 필요" aria-pressed="${F === '확인 필요'}">확인할 것 있음 ${people.filter(p => need(p) === 0).length}</button>
      <span class="sp"></span>
      ${t.closed ? '' : (() => { const k = [...(S.rmSel || [])].filter(e => people.some(p => p.emp_no === e && !p.claim)).length;
        return `<button type="button" class="btn line sm dzb" id="rmMany" ${k ? '' : 'disabled'} title="미제출자만 뺄 수 있어요">대상자에서 제외${k ? ` (${k})` : ''}</button>`; })()}
      <label class="k" for="ptSel">교통</label><select class="in" id="ptSel">${['전체', ...T_ORDER.filter(tCount)].map(x => `<option value="${x}" ${TF === x ? 'selected' : ''}>${x === '전체' ? '전체' : esc(T_NAME[x] || x)} (${x === '전체' ? people.filter(p => p.claim).length : tCount(x)})</option>`).join('')}</select>
    </div>
    ${TF === '자차' ? (() => { const cs = people.filter(p => p.claim && transOf(p.claim).includes('자차')).map(p => p.claim);
      const wait = cs.filter(cl => cl.status === '제출' && carRows(cl).length && !cl.car_decision).length;
      const act = cs.reduce((a, cl) => a + carRows(cl).reduce((b, { r }) => b + (Number(r.carFare) || 0), 0), 0);
      const base = cs.reduce((a, cl) => a + carRows(cl).reduce((b, { r }) => b + (Number(r.baseFare) || 0), 0), 0);
      return `<div class="sumbar"><div><span>자가용 청구</span><b>${cs.length}건</b></div><div><span>사유 판단 대기</span><b style="color:var(--warn)">${wait}건</b></div><div><span>자가용 실비 합계</span><b>${won(act)}원</b></div><div><span>열차·버스 기준 합계</span><b>${won(base)}원</b></div></div>`; })() : ''}
    <div class="scroll"><table><tr>${t.closed ? '' : `<th class="tck" style="width:36px"><input type="checkbox" id="rmAll" aria-label="미제출자 모두 고르기" ${shown.some(p => !p.claim) && shown.filter(p => !p.claim).every(p => S.rmSel?.has(p.emp_no)) ? 'checked' : ''}></th>`}<th>이름</th><th>소속</th><th>교통</th><th class="n">청구액</th><th>상태</th><th></th></tr>
      ${shown.map(p => { const cl = p.claim;
        const fl = cl?.status === '제출' ? flagsOf(p) : [];
        const menu = cl ? [`<button type="button" data-pdf="${cl.id}">청구서 PDF 받기</button>`,
            cl.photos_archived ? '' : `<button type="button" data-edit="${cl.id}" data-name="${esc(p.name)}">내용 수정</button><button type="button" data-remake="${cl.id}">PDF 다시 만들기</button>`,
            cl.status === '보완요청' ? `<button type="button" data-notify="${esc(p.emp_no)}">보완요청 알림 문구</button>` : '',
            ['보완요청', '확인완료'].includes(cl.status) && !t.closed ? `<button type="button" data-undo="${cl.id}">${cl.status === '확인완료' ? '확인 취소' : '보완요청 취소'}</button>` : '',
            ['제출', '확인완료'].includes(cl.status) && !t.closed ? `<hr><button type="button" class="dz" data-fix="${cl.id}" data-name="${esc(p.name)}">보완요청</button>` : '',
            cl.paid_on ? '' : `<hr><button type="button" class="dz" data-delclaim="${cl.id}" data-name="${esc(p.name)}">청구 삭제</button>`].join('')
          : '';
        return `<tr>${t.closed ? '' : `<td class="tck">${cl ? '' : `<input type="checkbox" data-rmsel="${esc(p.emp_no)}" aria-label="${esc(p.name)} 고르기" ${S.rmSel?.has(p.emp_no) ? 'checked' : ''}>`}</td>`}<td class="who">${cl ? `<button type="button" class="lk2" data-rv="${cl.id}"><b>${esc(p.name)}</b></button>` : `<b>${esc(p.name)}</b>`}<span class="k">${esc(p.emp_no)}${p.activated ? '' : ', 앱 미가입'}</span></td>
          <td>${esc(cl?.branch || p.branch || '-')}${cl && cl.branch_registered && cl.branch !== cl.branch_registered ? ' <span class="badge b-due">소속 변경</span>' : ''}</td>
          <td>${cl ? transOf(cl).map(tChip).join('') : ''}</td>
          <td class="n">${cl ? won(cl.totals?.total) + '원' : '-'}</td>
          <td>${cl ? `<span class="badge ${STATUS[cl.status]}">${esc(cl.status === '제출' ? '확인 대기' : cl.status)}</span>${cl.status === '제출' && cl.need?.length ? ` <span class="k">증빙 ${cl.need.filter(j => cl.checks?.[j]).length}/${cl.need.length}</span>` : ''}${cl.status !== '제출' && lateOf(cl, dl) ? ' <span class="badge b-due">기한 후 제출</span>' : ''}
            ${cl.status === '제출' ? `<div class="flags">${blocking(fl).length ? fl.map(x => String(x).startsWith('참고:') ? `<span class="m">${esc(x)}</span>` : esc(x)).join(', ') : '<span style="color:var(--ok)">바로 확인 가능</span>'}</div>` : ''}
            ${cl.status === '보완요청' ? `<div class="k">${esc(cl.fix_memo)}</div>` : ''}
            ${cl.notes ? `<div class="k">${esc(cl.notes).replace(/\n/g, '<br>')}</div>` : ''}
            <details class="k hist"><summary>처리 기록</summary>${hist(cl)}</details>` : '<span class="badge b-mute">미제출</span>'}</td>
          <td class="act">${cl?.status === '제출' ? `<button type="button" class="btn sm" data-rv="${cl.id}">검토</button>` : cl ? `<button type="button" class="btn line sm" data-pdf="${cl.id}">PDF</button>` : t.closed ? '' : `<button type="button" class="btn line sm dzb" data-rm="${esc(p.emp_no)}" data-name="${esc(p.name)}">제외</button>`}${menu ? `<details class="menu"><summary class="dots" aria-label="${esc(p.name)} 더보기" role="button">⋯</summary><div class="pop">${menu}</div></details>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="k">해당하는 사람이 없어요.</td></tr>'}
    </table></div></section>`;
}

// ══ 직원 탭 ══
const appUrl = () => new URL('../app/', location.href).href;
const empState = e => !e.active ? '퇴직·제외' : e.locked ? '잠김' : e.activated ? '가입' : '미가입';
function staffTab() {
  const q = S.staffQ.trim(), F = S.staffF;
  // 찾을 때는 상태 칩과 상관없이 모든 직원에서 찾음
  const list = S.emps.filter(e => (q || F === '전체' || empState(e) === F) && (!q || e.name.includes(q) || e.emp_no.includes(q) || String(e.branch || '').includes(q)));
  const N = S.staffN || 100, adm = S.emps.filter(e => e.active && e.is_admin);
  const cnt = k => S.emps.filter(e => empState(e) === k).length;
  const p = S.imp;
  return `<div class="grid">
  <section class="panel"><h2>직원 명단 올리기</h2>
    <p class="k" style="margin:0">엑셀 파일을 고르거나, 엑셀에서 <b>사번 · 이름 · 소속</b> 세 칸을 복사해 붙여넣으세요. 저장 전에 바뀌는 내용을 먼저 보여 드려요.</p>
    <label class="btn line" style="text-align:center">엑셀 파일 고르기 (.xlsx · .csv)<input type="file" id="impFile" accept=".xlsx,.xls,.csv" class="sr"></label>
    <textarea class="in" id="impText" placeholder="20231234	홍길동	대전지사">${esc(S.impText || '')}</textarea>
    <button type="button" class="btn" id="impPrev">미리보기</button>
    ${p ? `<div class="card2">
      <b>${p.total.toLocaleString('ko-KR')}명 읽음</b>${(() => { const n = [...p.add, ...p.change, ...p.back].filter(r => !r.branch).length; return n ? ` <span class="badge b-bad">소속 미입력 ${n}명</span>` : ''; })()}
      <div class="legend"><span style="--c:var(--ok)">새로 ${p.add.length}</span><span style="--c:var(--warn)">변경 ${p.change.length}</span><span style="--c:var(--navy)">다시 사용 ${p.back.length}</span><span style="--c:var(--line)">그대로 ${p.same}</span></div>
      ${p.add.length ? `<details><summary>새로 추가 ${p.add.length}명</summary><ul class="mlist">${p.add.map(r => `<li>${esc(r.emp_no)} ${esc(r.name)} <span class="r k">${esc(r.branch || r.brRaw || '소속 없음')}</span></li>`).join('')}</ul></details>` : ''}
      ${p.change.length + p.back.length ? `<details open><summary>바뀌는 사람 ${p.change.length + p.back.length}명</summary><ul class="mlist">${[...p.change, ...p.back].map(r => `<li>${esc(r.emp_no)} ${esc(r.name)} <span class="r k">${esc(r.diff)}</span></li>`).join('')}</ul></details>` : ''}
      ${p.missing.length ? `<div class="note warn">이 명단에 없는 사람 ${p.missing.length}명: ${p.missing.slice(0, 30).map(m => esc(m.name)).join(', ')}${p.missing.length > 30 ? ' 외' : ''}
        <label style="display:flex;gap:6px;margin-top:6px"><input type="checkbox" id="impOff"> 이 사람들을 퇴직·제외로 바꾸기 (전체 명단을 올릴 때만)</label></div>` : ''}
      ${p.bad.length ? `<div class="note warn">확인할 줄:<br>${p.bad.slice(0, 50).map(esc).join('<br>')}</div>` : ''}
      <button type="button" class="btn" id="impSave" ${p.total ? '' : 'disabled'}>${p.total}명 저장</button></div>` : ''}
  </section>
  <section class="panel"><h2>대상자 묶음</h2>
    <p class="k" style="margin:0 0 8px">자주 쓰는 명단(중앙위원, 대의원 등)을 저장해 두면 출장을 만들 때 한 번에 불러와요. 같은 이름으로 저장하면 바뀐 명단으로 덮어써요.</p>
    ${S.groups.length ? `<ul class="mlist">${S.groups.map(g => `<li><b>${esc(g.name)}</b> <span class="k">${g.members.length}명</span><span class="r"><button type="button" class="lk2" data-gedit="${g.id}">불러와서 고치기</button> <button type="button" class="lk2 bad" data-gdel="${g.id}">삭제</button></span></li>`).join('')}</ul>` : '<p class="k">아직 저장한 묶음이 없어요.</p>'}
    <label class="field"><span>묶음 이름</span><input class="in" id="grpName" maxlength="40" value="${esc(S.grpName)}" placeholder="예: 중앙위원"></label>
    <div class="field"><span>대상자 — 이름이나 사번을 입력하고 고르거나, 엑셀에서 여러 명을 복사해 붙여넣으세요</span>${pickerHtml('grp', S.grpMatch)}</div>
    <button type="button" class="btn" id="grpSave">묶음 저장</button>
  </section>
  <section class="panel full"><h2>현재 담당자 ${adm.length}명</h2>
    <ul class="mlist">${adm.map(e => `<li><b>${esc(e.name)}</b> <span class="k">${esc(e.emp_no)} · ${esc(e.branch || '소속 미입력')}</span><span class="r">${e.emp_no !== S.me?.emp_no ? `<button type="button" class="btn ghost sm" data-adm="${esc(e.emp_no)}" data-on="" data-name="${esc(e.name)}">담당자 해제</button>` : '<span class="k">나</span>'}</span></li>`).join('')}</ul>
    <p class="k" style="margin:0">담당자는 아래 명단에서 앱에 가입한 사람만 지정할 수 있어요.</p></section>
  <section class="panel full"><h2>직원 ${S.emps.length.toLocaleString('ko-KR')}명</h2>
    <div class="acts">${['전체', '미가입', '가입', '잠김', '퇴직·제외'].map(x => `<button type="button" class="chipb" data-sf="${x}" aria-pressed="${F === x}">${x}${x === '전체' ? '' : ' ' + cnt(x).toLocaleString('ko-KR')}</button>`).join('')}</div>
    <div class="acts"><input class="in" id="staffQ" placeholder="이름·사번·소속으로 찾기" value="${esc(S.staffQ)}" style="flex:1;min-width:140px">
      ${cnt('미가입') ? `<button type="button" class="btn line sm" id="joinMsg">가입 안내 문구 복사</button>` : ''}</div>
    <div class="scroll"><table><tr><th>사번</th><th>이름</th><th>소속</th><th>앱</th><th></th></tr>
      ${list.slice(0, N).map(e => { const s = empState(e);
        return `<tr><td>${esc(e.emp_no)}</td><td>${esc(e.name)}${e.is_admin ? ' <span class="badge b-sub">담당자</span>' : ''}</td><td>${esc(e.branch || '-')}</td>
        <td><span class="badge ${{ 가입: 'b-ok', 잠김: 'b-bad', 미가입: 'b-mute', '퇴직·제외': 'b-mute' }[s]}">${s}</span></td>
        <td><div class="acts">${!e.active ? '' : e.activated || e.locked ? `<button type="button" class="btn ghost sm" data-reset="${esc(e.emp_no)}" data-name="${esc(e.name)}">PIN 초기화</button>` : ''}
          ${e.active && e.emp_no !== S.me?.emp_no && (e.activated || e.is_admin) ? `<button type="button" class="btn ghost sm" data-adm="${esc(e.emp_no)}" data-on="${e.is_admin ? '' : '1'}" data-name="${esc(e.name)}">${e.is_admin ? '담당자 해제' : '담당자로 지정'}</button>` : ''}</div></td></tr>`; }).join('')}
    </table></div>${list.length > N ? `<button type="button" class="btn line sm" id="staffMore">더 보기 (${(list.length - N).toLocaleString('ko-KR')}명 남음)</button>` : ''}</section>
</div>`;
}

// ══ 설정 탭 ══
const mb = b => (b / 1024 / 1024).toFixed(1) + 'MB';
// ══ 지급 ══ 확인완료된 청구를 지급 처리하고, 월별·사람별로 모아 봄 (출장 시작일의 연도 기준)
async function loadPay() {
  const y = S.payYear;
  const { data, error } = await sb.from('claims').select('id,emp_no,status,branch,bank,account,holder,totals,paid_on,trips!inner(name,purpose,start_date),employees(name)')
    .in('status', ['확인완료', '마감']).gte('trips.start_date', `${y}-01-01`).lte('trips.start_date', `${y}-12-31`);
  if (error) throw new Error(error.message);
  S.pay = data.sort((a, b) => String(a.trips.start_date).localeCompare(String(b.trips.start_date)) || String(a.branch).localeCompare(String(b.branch)));
  S.paySel = new Set();   // 실수로 한꺼번에 지급완료하지 않도록 처음엔 아무것도 안 고름
}
function payTab() {
  const y = S.payYear, list = S.pay;
  const years = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - i);
  const head = `<div class="acts"><select class="in" id="payYear" style="max-width:140px">${years.map(v => `<option ${v === y ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <span class="k">출장 시작일 기준 · 확인완료된 청구만</span></div>`;
  if (!list) return `<div class="grid"><section class="panel"><h2>지급 관리</h2>${head}<p class="k">불러오는 중…</p></section></div>`;
  const unpaid = list.filter(c => !c.paid_on), paid = list.filter(c => c.paid_on);
  const tot = a => a.reduce((s, c) => s + (c.totals?.total || 0), 0);
  const sel = unpaid.filter(c => S.paySel.has(c.id));
  const months = {}; paid.forEach(c => { const m = c.paid_on.slice(0, 7); (months[m] = months[m] || []).push(c); });
  const people = {}; paid.forEach(c => { const p = people[c.emp_no] = people[c.emp_no] || { name: c.employees?.name, emp_no: c.emp_no, branch: c.branch, n: 0, sum: 0 }; p.n++; p.sum += c.totals?.total || 0; });
  const q = (S.payQ || '').trim();
  const ppl = Object.values(people).filter(p => !q || String(p.name).includes(q) || p.emp_no.includes(q)).sort((a, b) => b.sum - a.sum);
  const K = ['fare', 'daily', 'meal', 'lodging', 'etc'], KL = { fare: '운임', daily: '일비', meal: '식비', lodging: '숙박비', etc: '기타' };
  const ks = a => Object.fromEntries(K.map(k => [k, a.reduce((s, c) => s + (c.totals?.[k] || 0), 0)]));
  return `<div class="grid">
  <section class="panel"><h2>지급할 청구 · ${unpaid.length}건 ${won(tot(unpaid))}원</h2>${head}
    ${unpaid.length ? `<div class="acts"><label class="k">지급일 <input class="in" type="date" id="payOn" value="${esc(S.payOn || today())}" style="max-width:170px"></label>
      <button type="button" class="btn sm" id="payDo" ${sel.length ? '' : 'disabled'}>고른 ${sel.length}건 지급완료 (${won(tot(sel))}원)</button>
      <button type="button" class="btn line sm" id="payBulk" ${sel.length ? '' : 'disabled'}>고른 건 입금 목록 엑셀</button></div>
    <div class="scroll"><table><tr><th><input type="checkbox" id="payAll" ${sel.length === unpaid.length ? 'checked' : ''} aria-label="모두 고르기"></th><th>출장</th><th>이름</th><th>소속</th><th>계좌</th><th class="n">금액</th></tr>
      ${unpaid.map(c => `<tr><td><input type="checkbox" data-paysel="${c.id}" ${S.paySel.has(c.id) ? 'checked' : ''} aria-label="${esc(c.employees?.name)}"></td><td>${esc(c.trips.name)}</td><td>${esc(c.employees?.name)}<br><span class="k">${esc(c.emp_no)}</span></td>
        <td>${esc(c.branch)}</td><td class="k">${esc(normBank(c.bank))} ${esc(c.account)}<br>${esc(c.holder)}</td><td class="n">${won(c.totals?.total)}원</td></tr>`).join('')}</table></div>`
    : '<p class="k">지급할 청구가 없어요. 출장 탭에서 확인완료한 청구가 여기에 모여요.</p>'}
  </section>
  <section class="panel"><h2>${y}년 지급 내역 · ${paid.length}건 ${won(tot(paid))}원</h2>
    <div class="acts"><button type="button" class="btn line sm" id="payYearXlsx" ${paid.length ? '' : 'disabled'}>지급 내역 엑셀 (연간)</button></div>
    <div class="scroll"><table><tr><th>지급 월</th><th class="n">건수</th>${K.map(k => `<th class="n">${KL[k]}</th>`).join('')}<th class="n">합계</th></tr>
      ${Object.keys(months).sort().map(m => { const a = months[m], s = ks(a); return `<tr><td><details><summary>${Number(m.slice(5))}월</summary>
        ${a.map(c => `<div class="k">${esc(c.paid_on.slice(5))} ${esc(c.employees?.name)} · ${esc(c.trips.name)} · ${won(c.totals?.total)}원 <button type="button" class="lk2 bad" data-unpay="${c.id}">지급 취소</button></div>`).join('')}</details></td>
        <td class="n">${a.length}</td>${K.map(k => `<td class="n">${won(s[k])}</td>`).join('')}<td class="n"><b>${won(tot(a))}</b></td></tr>`; }).join('') || '<tr><td colspan="8" class="k">아직 지급한 청구가 없어요.</td></tr>'}
    </table></div>
    <h3 style="margin:18px 0 6px;font-size:15px">사람별 (${y}년 지급 합계)</h3>
    <input class="in" id="payQ" placeholder="이름·사번으로 찾기" value="${esc(q)}" style="max-width:260px">
    <div class="scroll" style="max-height:360px;overflow:auto"><table><tr><th>이름</th><th>소속</th><th class="n">건수</th><th class="n">합계</th></tr>
      ${ppl.slice(0, 300).map(p => `<tr><td>${esc(p.name)} <span class="k">${esc(p.emp_no)}</span></td><td>${esc(p.branch)}</td><td class="n">${p.n}</td><td class="n">${won(p.sum)}원</td></tr>`).join('')}</table></div>
  </section></div>`;
}
async function payXlsx(rows, file) {
  const X = await run(() => loadLib(XLSX_URL, 'XLSX')); if (!X) return;
  const out = rows.map(c => ({ 지급일: c.paid_on || '', 출장: c.trips.name, 사번: c.emp_no, 성명: c.employees?.name, 소속: c.branch, 은행: normBank(c.bank), 계좌번호: c.account, 예금주: c.holder,
    운임: c.totals.fare, 일비: c.totals.daily, 숙박비: c.totals.lodging, 식비: c.totals.meal, 기타: c.totals.etc, 합계: c.totals.total }));
  const sum = k => out.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  out.push({ 지급일: '', 출장: '합계', 사번: '', 성명: out.length + '건', 소속: '', 은행: '', 계좌번호: '', 예금주: '', 운임: sum('운임'), 일비: sum('일비'), 숙박비: sum('숙박비'), 식비: sum('식비'), 기타: sum('기타'), 합계: sum('합계') });
  const ws = X.utils.json_to_sheet(out);
  ws['!cols'] = [11, 24, 10, 8, 12, 8, 18, 8, 9, 9, 9, 9, 8, 11].map(w => ({ wch: w }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '지급'); X.writeFile(wb, file);
}
// 차량 소모품비: 적용 시작일별 금액. 다음 시작일 전날까지 적용
function consPanel() {
  const L = S.cons || [], today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const cur = L.find(x => String(x.start_date) <= today);
  const until = i => (i > 0 ? addDays(String(L[i - 1].start_date), -1) : '');
  const when = (x, i) => (String(x.start_date) <= '2000-01-01' ? '처음부터' : esc(x.start_date) + '부터') + (until(i) ? ` ~ ${esc(until(i))}` : ' ~ 계속');
  return `<section class="panel"><h2>차량 소모품비 (원/km)</h2>
    <p class="k" style="margin:0">자가용 1km 단가에 더하는 금액이에요. <b>출장 첫날</b>에 적용되는 금액으로 계산해요. 지금 적용: <b>${cur ? won(cur.amount) + '원' : '-'}</b>
    · 바꾸면 오피넷 자동 단가가 그 기간 금액으로 다시 계산돼요. 이미 낸 청구는 그대로이고, 다시 제출하거나 [내용 수정]할 때 새 금액이 들어가요.</p>
    <table><tr><th>적용 기간</th><th class="n">소모품비</th><th>메모</th><th></th></tr>${L.map((x, i) => `<tr${x === cur ? ' style="font-weight:700"' : ''}><td>${when(x, i)}${x === cur ? ' <span class="badge b-ok">지금</span>' : ''}</td><td class="n">${won(x.amount)}원</td><td>${esc(x.note || '')}</td>
      <td class="act">${L.length > 1 ? `<button type="button" class="btn ghost sm" data-consdel="${esc(x.start_date)}">삭제</button>` : ''}</td></tr>`).join('')}</table>
    <div class="row3"><label class="field"><span>적용 시작일</span><input class="in" type="date" id="consDate"></label><label class="field"><span>소모품비 (원/km)</span><input class="in" id="consAmt" inputmode="numeric" placeholder="예: 110"></label><label class="field"><span>메모</span><input class="in" id="consNote" placeholder="예: 사무규칙 개정"></label></div>
    <button type="button" class="btn" id="consSave">소모품비 저장</button>
    <p class="k" style="margin:0">같은 시작일로 다시 저장하면 금액이 바뀌어요.</p></section>`;
}
function settingsTab() {
  const st = S.storage;
  const pct = st ? Math.min(100, st.total / st.limit * 100) : 0;
  return `<div class="grid"><section class="panel"><h2>유류대 단가 (원/km)</h2>
    <p class="k" style="margin:0">매일 오피넷(한국석유공사)의 전국 보통휘발유 평균가격을 자동으로 받아요. 자가용 운임은 <b>출장 첫날</b>의 단가로 계산해요(그날 값이 없으면 바로 전 날짜 값). 단가 = 휘발유 평균가 ÷ 연비 10km + 차량 소모품비(아래 표에서 그날 적용되는 금액)</p>
    <button type="button" class="btn line" id="fuelSync">지금 오피넷에서 받기</button>
    <table><tr><th>날짜</th><th class="n">단가</th><th>근거</th></tr>${(S.fuel || []).slice(0, S.fuelAll ? 999 : 10).map(r => `<tr><td>${esc(r.start_date)}</td><td class="n">${r.rate}</td><td>${esc(r.note || '')}</td></tr>`).join('')}</table>
    ${(S.fuel || []).length > 10 && !S.fuelAll ? `<button type="button" class="btn line" id="fuelAll">전체 보기 (${S.fuel.length}건)</button>` : ''}
    <details><summary class="k">직접 입력 (오피넷 값을 고치거나 비어 있는 날짜를 채울 때)</summary>
    <div class="row3"><input class="in" type="date" id="fuelDate"><input class="in" id="fuelRate" inputmode="numeric" placeholder="단가(원/km)"><input class="in" id="fuelNote" placeholder="메모"></div>
    <button type="button" class="btn" id="fuelSave">단가 저장</button><p class="k" style="margin:0">직접 넣은 날짜는 오피넷 값으로 덮어쓰지 않아요.</p></details></section>
    ${consPanel()}
    <section class="panel"><h2>앱 주소</h2><p class="k" style="margin:0">직원에게 이 주소를 보내 주세요. 휴대폰에서 열고 "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요.</p>
      <input class="in" readonly value="${esc(appUrl())}"><button type="button" class="btn line" id="copyUrl">주소 복사</button></section>
    <section class="panel"><h2>사진·PDF 보관함</h2>
      ${st ? `<div class="prog" aria-hidden="true"><i style="width:${pct}%;background:${pct > 85 ? 'var(--bad)' : pct > 65 ? 'var(--warn)' : 'var(--ok)'}"></i></div>
      <div><b>${mb(st.total)}</b> / ${mb(st.limit)} 사용 (${pct.toFixed(1)}%)</div>
      <div class="k">청구서 PDF ${mb(st.by.pdf?.bytes || 0)} (${st.by.pdf?.files || 0}개) · 사진 ${mb(st.by.photo?.bytes || 0)} (${st.by.photo?.files || 0}장) · 서명 ${mb(st.by.sign?.bytes || 0)} · 임시 ${mb(st.by.tmp?.bytes || 0)}${st.cleaned ? ` · 방금 임시 사진 ${st.cleaned}장 정리` : ''}</div>
      ${pct > 65 ? '<div class="note warn">보관함이 차고 있어요. 지난 출장을 마감하면 원본 사진이 정리돼요(사진은 PDF 안에 남아요). 오래된 PDF는 [PDF 모두 받기]로 내려받아 보관해 두세요.</div>' : ''}
      <p class="k" style="margin:0">사진은 올릴 때 자동으로 줄이고(한 장 보통 0.2~0.4MB), 제출하지 않은 임시 사진은 30일 뒤 지워요. 출장을 마감하면 원본 사진을 지우고 PDF만 남겨요.</p>` : '<div class="spin"></div>'}
    </section>
    <section class="panel"><h2>담당자 처리 기록</h2>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <select id="auBy" aria-label="누가"><option value="">모든 담당자</option>${(S.auPeople || []).map(p => `<option value="${esc(p.emp_no)}" ${S.auBy === p.emp_no ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <select id="auWhat" aria-label="무엇을"><option value="">모든 작업</option>${(S.auActions || []).map(a => `<option ${S.auWhat === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      </div>
      <div class="scroll"><table><tr><th>때</th><th>누가</th><th>무엇을</th></tr>
        ${(S.audit || []).map(l => `<tr><td class="k">${new Date(l.at).toLocaleString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${esc(l.byName)}</td><td>${esc(l.action)}${auDetail(l.detail) ? `<br><span class="k">${esc(auDetail(l.detail))}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="k">기록이 없어요.</td></tr>'}
      </table></div>
      ${S.auMore ? '<button type="button" class="btn line sm" id="auMore">더 보기</button>' : ''}
      <p class="k" style="margin:0">청구별 확인·보완요청 기록은 제출 현황의 [처리 기록]에 있어요.</p></section></div>`;
}

// ══ 그리기 · 불러오기 ══
// 예전 기록에 남은 JSON 원문을 문장으로 ({"deadline":"2026-10-30"} → 마감일 10.30로 변경)
function auDetail(d) {
  if (!d || d[0] !== '{') return d || '';
  try {
    const o = JSON.parse(d), out = [];
    if ('deadline' in o) out.push(o.deadline ? `마감일 ${md(o.deadline)}로 변경` : '마감일 없앰');
    if (o.lodging) out.push(`숙박 '${o.lodging}'로 변경`);
    if ('rally' in o) out.push(o.rally ? '대회 출장으로 표시' : '대회 출장 표시 해제');
    if (o.abroad) out.push('국외 출장 정보 변경');
    if (o.name) out.push(`출장 정보 변경 (${o.name})`);
    return out.join(', ');
  } catch (_) { return d; }
}
async function loadAudit(more) {
  const last = more && S.audit?.length ? S.audit[S.audit.length - 1].at : null;
  const r = await api('admin.audit', { limit: 20, before: last, by: S.auBy || null, what: S.auWhat || null });
  S.audit = more ? [...S.audit, ...r.log] : r.log; S.auMore = r.more; S.auPeople = r.people; S.auActions = r.actions;
}

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === S.tab));
  $('main').innerHTML = S.tab === 'trips' ? tripsTab() : S.tab === 'detail' ? detailTab() : S.tab === 'review' ? reviewTab() : S.tab === 'act' ? actTab() : S.tab === 'staff' ? staffTab() : S.tab === 'pay' ? payTab() : settingsTab();
}
async function loadEmps() { S.emps = (await api('admin.employees')).employees.filter(e => !/^T9\d{3}$/.test(e.emp_no)); }   // 자동 시험용 계정(T9xxx)은 명단에서 숨김
async function loadTrips() { S.trips = (await api('admin.trips')).trips; reviewBadge(); }
function reviewBadge() {
  const n = (S.trips || []).reduce((a, t) => a + ((t.counts || {})['제출'] || 0), 0), b = document.querySelector('#tabs [data-tab="review"]');
  if (b) b.innerHTML = n ? `검토 <span class="tabn">${n.toLocaleString('ko-KR')}</span>` : '검토';
}
async function loadGroups() { S.groups = (await api('admin.groups')).groups || []; }
async function loadDetail(id) { S.sel = id; S.detail = await api('admin.trip', { trip_id: id }); }
async function reload() { await Promise.all([loadTrips(), S.sel ? loadDetail(S.sel) : null, S.tab === 'review' ? loadQueue() : null]); render(); }
async function loadQueue() { S.queue = (await api('admin.queue')).claims; }
const admins = () => S.emps.filter(e => e.active && e.is_admin);
const adminName = no => S.emps.find(e => e.emp_no === no)?.name || '';
// 검토 탭: 모든 출장의 확인 대기 청구를 한곳에서 (내 담당 / 전체 / 담당자 없음, 교통별)
function qShown() {
  const TR = S.qTrip || '전체', TF = S.qT || '전체';
  return (S.queue || []).filter(c => (TR === '전체' || c.trip_id === TR) && (TF === '전체' || transOf(c).includes(TF)))
    .sort((a, b) => T_ORDER.indexOf(transOf(a)[0]) - T_ORDER.indexOf(transOf(b)[0]) || String(a.submitted_at).localeCompare(String(b.submitted_at)));
}
function reviewTab() {
  if (!S.queue) return '<section class="panel"><h2>검토</h2><p class="k">불러오는 중…</p></section>';
  const Q = S.queue, TR = S.qTrip || '전체', TF = S.qT || '전체', list = qShown();
  const trips = [...new Map(Q.map(c => [c.trip_id, c.trip])).entries()].sort((a, b) => String(a[1].start_date).localeCompare(String(b[1].start_date)));
  const base = Q.filter(c => TR === '전체' || c.trip_id === TR);
  const tN = t => base.filter(c => transOf(c).includes(t)).length;
  const quick = list.filter(c => !blocking(c.flags).length && !c.late);
  return `<section class="panel"><h2>검토 · 확인 대기 ${Q.length}건</h2>
    <p class="k" style="margin:0">모든 출장의 확인 대기 청구를 모았어요. 담당자 모두가 함께 검토해요.</p>
    <label class="field" style="max-width:520px"><span>출장 (확인 대기가 있는 출장만)</span><select class="in" id="qTripSel"><option value="전체" ${TR === '전체' ? 'selected' : ''}>전체 ${Q.length}건</option>${trips.map(([id, t]) => `<option value="${esc(id)}" ${TR === id ? 'selected' : ''}>${esc(t.name)} · ${Q.filter(c => c.trip_id === id).length}건</option>`).join('')}</select></label>
    <div class="acts"><span class="k">교통</span>${['전체', ...T_ORDER.filter(tN)].map(x => `<button type="button" class="chipb" data-qt="${x}" aria-pressed="${TF === x}">${x === '전체' ? '전체' : esc(T_NAME[x] || x)} ${x === '전체' ? base.length : tN(x)}</button>`).join('')}</div>
    <div class="acts">${list.length ? `<button type="button" class="btn sm" id="qStart">${TF === '전체' ? '' : esc(T_NAME[TF] || TF) + ' '}${list.length}건 검토 시작</button>` : ''}
      ${quick.length ? `<button type="button" class="btn line sm" id="qQuick">사진으로 빠르게 확인 (${quick.length}건)</button>` : ''}</div>
    <div class="scroll"><table><tr><th>출장</th><th>이름</th><th>교통</th><th class="n">청구액</th><th>확인할 것</th><th></th></tr>
      ${list.map(c => `<tr><td>${esc(c.trip.name)}<br><span class="k">제출 ${c.submitted_at ? md(c.submitted_at.slice(0, 10)) : '-'}${c.late ? ' · 기한 후' : ''}</span></td>
        <td><button type="button" class="lk2" data-qrv="${c.id}"><b>${esc(c.name)}</b></button><br><span class="k">${esc(c.branch || '')}</span></td>
        <td>${transOf(c).map(tChip).join('')}</td><td class="n">${won(c.totals?.total)}원</td>
        <td>${blocking(c.flags).map(f => `<span class="badge b-due">${esc(f)}</span>`).join(' ') || '<span class="badge b-ok">바로 확인 가능</span>'}${c.need?.length ? ` <span class="badge b-mute">구간 확인 ${c.need.filter(j => c.checks?.[j]).length}/${c.need.length}</span>` : ''}</td>
        <td><button type="button" class="lk2" data-qrv="${c.id}"><b>검토</b></button></td></tr>`).join('') || '<tr><td colspan="6" class="k">확인 대기 청구가 없어요.</td></tr>'}
    </table></div></section>`;
}
async function loadSettings() {
  const [{ data }, st, au, cs] = await Promise.all([sb.from('fuel_rates').select('*').order('start_date', { ascending: false }), api('admin.storage').catch(() => null), loadAudit().catch(() => { S.audit = []; }), api('admin.consumables').catch(() => ({ list: [] }))]);
  S.fuel = data || []; S.storage = st; S.cons = cs.list || [];
}
// 바깥 라이브러리 (필요할 때만): 엑셀 SheetJS, 압축 JSZip
const libs = {};
const loadLib = (url, name) => libs[name] || (libs[name] = new Promise((ok, no) => {
  const sc = document.createElement('script'); sc.src = url;
  sc.onload = () => (window[name] ? ok(window[name]) : no(new Error(name))); sc.onerror = () => { delete libs[name]; no(new Error('라이브러리를 불러오지 못했어요. 인터넷 연결을 확인하세요.')); };
  document.head.append(sc);
}));
const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
const ZIP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
const saveBlob = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
const copy = async (text, msg) => { await navigator.clipboard.writeText(text).catch(() => {}); toast(msg); };

// ══ 누름 ══
$('tabs').onclick = async e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  S.tab = b.dataset.tab;
  if (S.tab === 'detail' && !S.detail && S.trips.length) {
    const t = S.trips.find(x => !x.closed) || S.trips[0]; render(); await run(() => loadDetail(t.id));
  }
  if (S.tab === 'settings') { S.storage = null; render(); await run(loadSettings); }
  if (S.tab === 'review') { S.queue = null; render(); await run(loadQueue); }
  if (S.tab === 'act') { S.act = null; render(); await loadAct(); }
  if (S.tab === 'pay') { S.payYear = S.payYear || new Date().getFullYear(); S.pay = null; render(); await run(loadPay); }
  render();
};
$('logout').onclick = async () => { await sb.auth.signOut(); location.href = '../app/'; };
$('main').addEventListener('click', async e => {
  if (e.target.id === 'auMore') { await loadAudit(true).catch(err => toast(err.message)); return render(); }
  // 출장 목록 체크박스 (줄을 눌러 여는 것과 따로)
  if (e.target.closest('td.tck') && !e.target.matches('input')) { e.target.closest('td.tck').querySelector('input')?.click(); return; }
  if (e.target.matches('input[data-rmsel], #rmAll')) {
    const set = S.rmSel || (S.rmSel = new Set());
    if (e.target.id === 'rmAll') [...document.querySelectorAll('input[data-rmsel]')].forEach(x => (e.target.checked ? set.add(x.dataset.rmsel) : set.delete(x.dataset.rmsel)));
    else e.target.checked ? set.add(e.target.dataset.rmsel) : set.delete(e.target.dataset.rmsel);
    return render();
  }
  if (e.target.matches('input[data-tpick], #tAll')) {
    const set = new Set(S.tpick || []);
    if (e.target.id === 'tAll') [...document.querySelectorAll('input[data-tpick]')].forEach(x => (e.target.checked ? set.add(x.dataset.tpick) : set.delete(x.dataset.tpick)));
    else e.target.checked ? set.add(e.target.dataset.tpick) : set.delete(e.target.dataset.tpick);
    S.tpick = [...set]; return render();
  }
  const el = e.target.closest('button, [data-trip]'); if (!el) return;
  if (el.id === 'tEdit') return tripEditDialog(S.trips.find(t => t.id === S.tpick[0]));
  if (el.id === 'tDel') {
    const ts = S.trips.filter(t => S.tpick.includes(t.id)), k = ts.reduce((a, t) => a + Object.values(t.counts || {}).reduce((x, y) => x + y, 0), 0);
    if (!confirm(`출장 ${ts.length}개를 삭제할까요?\n${ts.map(t => '· ' + t.name).slice(0, 10).join('\n')}${ts.length > 10 ? `\n… 외 ${ts.length - 10}개` : ''}${k ? `\n\n제출된 청구 ${k}건과 첨부파일·PDF까지 모두 지워지고 되돌릴 수 없어요.` : ''}`)) return;
    if (k && prompt(`정말 지우려면 '삭제'라고 입력하세요. (청구 ${k}건)`) !== '삭제') return toast('삭제를 취소했어요');
    let n = 0; for (const t of ts) if (await run(() => api('admin.delete_trip', { trip_id: t.id, withClaims: true }))) n++;
    if (ts.some(t => t.id === S.sel)) { S.sel = null; S.detail = null; }
    S.tpick = []; toast(`출장 ${n}개를 삭제했어요`); return reload();
  }
  const f = S.form, d = S.detail;
  if (el.id === 'grpSave') {
    const ids = S.grpMatch.filter(x => x.pick).map(x => x.pick);
    if (!S.grpName.trim()) return toast('묶음 이름을 넣어 주세요.');
    if (!ids.length) return toast('대상자를 넣어 주세요.');
    if (S.grpMatch.some(x => x.hits.length > 1 && !x.pick)) return toast('같은 이름인 사람을 골라 주세요.');
    if (S.groups.some(g => g.name === S.grpName.trim()) && !confirm(`'${S.grpName.trim()}' 묶음을 지금 명단(${ids.length}명)으로 바꿀까요?`)) return;
    const r = await run(() => api('admin.save_group', { name: S.grpName.trim(), members: ids }));
    if (r) { toast(`'${S.grpName.trim()}' ${r.count}명을 저장했어요`); S.grpName = ''; S.grpMatch = []; await loadGroups(); render(); }
    return;
  }
  if (el.dataset.gedit) { const g = S.groups.find(x => x.id === el.dataset.gedit); S.grpName = g.name; S.grpMatch = []; render(); groupLoad('grp', g.id); $('grpName')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (el.dataset.gdel) { const g = S.groups.find(x => x.id === el.dataset.gdel); if (!confirm(`'${g.name}' 묶음을 지울까요? 이미 만든 출장의 대상자는 그대로예요.`)) return;
    if (await run(() => api('admin.delete_group', { id: g.id }), '지웠어요')) { await loadGroups(); render(); } return; }
  if (el.dataset.trip) { S.peopleF = '전체'; S.peopleT = '전체'; S.tab = 'detail'; await run(() => loadDetail(el.dataset.trip)); render(); scrollTo(0, 0); return; }
  if (el.id === 'toList') { S.tab = 'trips'; render(); return; }
  if (el.dataset.tripf) { S.tripF = el.dataset.tripf; return render(); }
  if (el.dataset.pf) { S.peopleF = S.peopleF === el.dataset.pf && el.closest('.ledger') ? '전체' : el.dataset.pf; render(); return; }
  if (el.dataset.adm) {
    const on = !!el.dataset.on;
    if (!confirm(on ? `${el.dataset.name} 님을 담당자로 지정할까요? 담당자 화면을 쓰고 모든 청구를 볼 수 있어요.` : `${el.dataset.name} 님의 담당자 권한을 해제할까요? 맡은 출장은 '담당자 없음'이 돼요.`)) return;
    if (await run(() => api('admin.set_admin', { emp_no: el.dataset.adm, on }), on ? '담당자로 지정했어요' : '담당자 권한을 해제했어요')) { await run(loadEmps); render(); }
    return;
  }
  if (el.dataset.qtrip) { if (S.qDragged) return; S.qTrip = el.dataset.qtrip; const x = $('qTrips')?.scrollLeft || 0; render(); if ($('qTrips')) $('qTrips').scrollLeft = x; return; }
  if (el.dataset.qt) { S.qT = el.dataset.qt; return render(); }
  if (el.dataset.qrv) { RV.queue = qShown().map(c => c.id); RV.quick = null; return rvLoad(el.dataset.qrv); }
  if (el.id === 'qStart') { const q = qShown(); if (!q.length) return; RV.queue = q.map(c => c.id); RV.quick = null; return rvLoad(q[0].id); }
  if (el.id === 'qQuick') { const ids = qShown().filter(c => !blocking(c.flags).length && !c.late).map(c => c.id); return quickOf(ids); }
  if (el.dataset.pt) { S.peopleT = el.dataset.pt; render(); return; }
  if (el.dataset.sf) { S.staffF = el.dataset.sf; S.staffN = 100; return render(); }
  if (el.id === 'staffMore') { S.staffN = (S.staffN || 100) + 100; return render(); }
  if (el.id === 'mkTrip') return makeTrip();
  if (el.id === 'fxEdit') {
    const t = S.detail.trip, v = prompt('적용 환율 (원/달러)\n이미 낸 청구는 재제출하거나 [내용 수정]으로 고쳐야 바뀌어요.', t.abroad.fx);
    if (!v) return;
    const r = await run(() => api('admin.update_trip', { trip_id: t.id, abroad: { ...t.abroad, fx: String(v).replace(/,/g, '') } }), '환율을 고쳤어요');
    if (r) { await loadDetail(t.id); render(); } return;
  }
  // 현황 처리
  if (el.dataset.pdf) { const r = await run(() => api('claim', { claim_id: el.dataset.pdf })); if (r?.pdf) await savePdf(r.pdf, r.pdf_name); return; }
  if (el.dataset.delclaim) {
    if (!confirm(`${el.dataset.name}님의 청구를 지울까요?\n올린 사진과 청구서 PDF도 함께 지워지고 되돌릴 수 없어요.\n대상자에는 남아서 다시 청구할 수 있어요.`)) return;
    const r = await run(() => api('admin.delete_claim', { claim_id: el.dataset.delclaim }), '청구를 지웠어요');
    if (r) reload(); return;
  }
  if (el.dataset.remake) { const r = await run(() => api('admin.remake_pdf', { claim_id: el.dataset.remake }), 'PDF를 다시 만들었어요'); if (r?.pdf) await savePdf(r.pdf, r.pdf_name); return; }
  if (el.dataset.car) { if (await carDecide(el.dataset.cid, el.dataset.car, el.dataset.name, el.dataset.amt, el.closest('.carcmp2'))) reload(); return; }
  if (el.dataset.rv) return openReview(el.dataset.rv);
  if (el.id === 'rvStart') { const q = rvQueue(); return q.length ? openReview(q[0]) : null; }
  if (el.id === 'quick') return openQuick();
  if (el.dataset.undo) { await run(() => api('admin.set_status', { claim_id: el.dataset.undo, status: '제출' }), '확인 대기로 되돌렸어요'); return reload(); }
  if (el.dataset.fix) return fixDialog(el.dataset.fix, el.dataset.name, d.people.find(x => x.claim?.id === el.dataset.fix)?.claim?.rows, null, d.trip.name);
  if (el.dataset.edit) return editDialog(el.dataset.edit, el.dataset.name);
  if (el.dataset.notify) { const p = d.people.find(x => x.emp_no === el.dataset.notify); return msgDialog('보완요청 알림 문구', fixMsg(p)); }
  if (el.id === 'rmMany') {
    const ids = [...(S.rmSel || [])].filter(e => d.people.some(p => p.emp_no === e && !p.claim)); if (!ids.length) return;
    const names = ids.map(e => d.people.find(p => p.emp_no === e)?.name).join(', ');
    if (!confirm(`${ids.length}명(${names})을 이 출장 대상자에서 제외할까요?`)) return;
    await run(async () => { for (const e of ids) await api('admin.remove_member', { trip_id: d.trip.id, emp_no: e }); }, `${ids.length}명을 제외했어요`);
    S.rmSel = new Set(); return reload();
  }
  if (el.dataset.rm) { if (!confirm(`${el.dataset.name} 님을 이 출장 대상자에서 제외할까요?`)) return; await run(() => api('admin.remove_member', { trip_id: d.trip.id, emp_no: el.dataset.rm }), '제외했어요'); return reload(); }
  if (el.id === 'remind') return msgDialog('미제출자 알림 문구', remindMsg());
  if (el.id === 'bulk') return tripBulk();
  if (el.id === 'payBulk') return bulkXls(S.pay.filter(c => !c.paid_on && S.paySel.has(c.id)).map(c => ({ bank: c.bank, account: c.account, holder: c.holder, name: c.employees?.name, total: c.totals?.total, purpose: c.trips?.purpose || c.trips?.name })), `입금목록_${today()}.xls`);
  // 지급
  if (el.id === 'payDo') {
    const on = $('payOn').value, ids = [...S.paySel];
    if (!on) return toast('지급일을 넣어 주세요.');
    const sum = S.pay.filter(c => S.paySel.has(c.id)).reduce((t, c) => t + (c.totals?.total || 0), 0);
    if (!confirm(`총 ${ids.length}건 · 합계 ${won(sum)}원\n${on} 지급완료로 처리할까요?\n(입금을 마친 뒤에 눌러 주세요)`)) return;
    if (await run(() => api('admin.mark_paid', { claim_ids: ids, paid_on: on }), `${ids.length}건 지급완료`)) { await run(loadPay); render(); } return;
  }
  if (el.dataset.unpay) { if (!confirm('이 청구의 지급 기록을 지울까요?')) return; if (await run(() => api('admin.mark_paid', { claim_ids: [el.dataset.unpay], paid_on: null }), '지급을 취소했어요')) { await run(loadPay); render(); } return; }
  if (el.id === 'payXlsx') return payXlsx(S.pay.filter(c => !c.paid_on && S.paySel.has(c.id)), `입금목록_${today()}.xlsx`);
  if (el.id === 'payYearXlsx') return payXlsx(S.pay.filter(c => c.paid_on).sort((a, b) => a.paid_on.localeCompare(b.paid_on)), `${S.payYear}년_지급내역.xlsx`);
  if (el.id === 'zip') return downloadZip();
  if (el.id === 'addMem') return addMembersDialog();
  if (el.id === 'editTrip') return deadlineDialog();
  if (el.id === 'close') {
    if (!confirm('출장을 마감할까요?\n· 확인완료 건은 마감으로 바뀌고 직원은 더 고칠 수 없어요.\n· 보관함 용량을 위해 원본 사진은 지우고 청구서 PDF(사진 포함)만 남겨요.')) return;
    const r = await run(() => api('admin.close_trip', { trip_id: d.trip.id })); if (r) toast(`마감했어요${r.archived ? ` · 원본 사진 ${r.archived}장 정리` : ''}`); return reload();
  }
  if (el.id === 'reopen') { await run(() => api('admin.close_trip', { trip_id: d.trip.id, closed: false }), '마감을 해제했어요'); return reload(); }
  if (el.id === 'delTrip') {
    const k = d.people.filter(p => p.claim).length;
    if (!confirm(k ? `'${d.trip.name}' 출장을 삭제할까요?\n제출된 청구 ${k}건과 첨부파일·PDF까지 모두 지워지고 되돌릴 수 없어요.` : `'${d.trip.name}' 출장을 삭제할까요?`)) return;
    if (k && prompt(`정말 지우려면 '삭제'라고 입력하세요. (청구 ${k}건)`) !== '삭제') return toast('삭제를 취소했어요');
    if (await run(() => api('admin.delete_trip', { trip_id: d.trip.id, withClaims: k > 0 }), '삭제했어요')) { S.sel = null; S.detail = null; S.tab = 'trips'; } return reload(); }
  // 직원
  if (el.id === 'impPrev') return previewImport();
  if (el.id === 'impSave') return saveImport();
  if (el.id === 'joinMsg') return copy(`[출장 여비 앱 안내]\n출장 여비는 이제 앱으로 청구해요.\n앱 주소: ${appUrl()}\n→ [가입하기]을 누르고 사번·이름을 넣은 뒤 숫자 6자리 PIN을 만드세요.\n휴대폰에서 "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요.`, '가입 안내 문구를 복사했어요');
  if (el.dataset.reset) {
    if (!confirm(`${el.dataset.name} 님의 PIN을 초기화할까요?\n잠금도 풀리고, 직원이 [가입하기]으로 사번·이름을 넣고 PIN을 다시 만들면 돼요.`)) return;
    const r = await run(() => api('admin.reset_pin', { emp_no: el.dataset.reset }));
    if (r) { await loadEmps(); render(); toast(`${r.name} 님 PIN을 초기화했어요. [가입하기]으로 다시 가입하면 돼요.`); } return;
  }
  // 설정
  if (el.id === 'fuelSync') { const r = await run(() => api('admin.sync_fuel')); if (r) toast(r.ok ? `오피넷 가격 ${r.saved}일치를 반영했어요` : r.error); await run(loadSettings); return render(); }
  if (el.id === 'fuelAll') { S.fuelAll = true; render(); return; }
  if (el.id === 'consSave') {
    const d = $('consDate').value, a = $('consAmt').value.replace(/[^\d]/g, '');
    if (!d || !a) return toast('적용 시작일과 금액을 넣어 주세요.');
    if (!confirm(`${d}부터 차량 소모품비를 ${won(+a)}원/km로 할까요?`)) return;
    const r = await run(() => api('admin.set_consumable', { start_date: d, amount: +a, note: $('consNote').value }));
    if (r) toast(`저장했어요${r.recalculated ? ` · 단가 ${r.recalculated}일치를 다시 계산했어요` : ''}`);
    await run(loadSettings); render(); return;
  }
  if (el.dataset.consdel) {
    if (!confirm(`${el.dataset.consdel}부터 적용하던 소모품비를 지울까요? 그 기간은 앞 기간의 금액으로 계산돼요.`)) return;
    const r = await run(() => api('admin.del_consumable', { start_date: el.dataset.consdel }));
    if (r) toast('지웠어요');
    await run(loadSettings); render(); return;
  }
  if (el.id === 'fuelSave') { await run(() => api('admin.set_fuel', { start_date: $('fuelDate').value, rate: $('fuelRate').value, note: $('fuelNote').value }), '저장했어요'); await run(loadSettings); return render(); }
  if (el.id === 'copyUrl') return copy(appUrl(), '주소를 복사했어요');
});
$('main').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.trip) e.target.click(); });
const keepFocus = (id, fn) => { const t = $(id), pos = t.selectionStart; fn(); render(); $(id).focus(); $(id).setSelectionRange(pos, pos); };
$('main').addEventListener('compositionend', e => e.target.dispatchEvent(new Event('input', { bubbles: true })));
$('main').addEventListener('input', e => {
  const t = e.target, f = S.form;
  if (e.isComposing && ['staffQ', 'tripQ', 'payQ'].includes(t.id)) return;   // 한글 조합 중에는 다시 그리지 않음
  if (t.id === 'staffQ') return keepFocus('staffQ', () => { S.staffQ = t.value; });
  if (t.id === 'tripQ') return keepFocus('tripQ', () => { S.tripQ = t.value; });
  if (t.id === 'impText') { S.impText = t.value; S.impRows = null; return; }
  if (t.id === 'grpName') { S.grpName = t.value; return; }
  if (t.id === 'payQ') return keepFocus('payQ', () => { S.payQ = t.value; });
  if (!f) return;
  if (t.id?.startsWith('f_') && t.type !== 'checkbox') { f[t.id.slice(2)] = t.value; return; }
});
$('main').addEventListener('change', async e => {
  if (e.target.id === 'qTripSel') { S.qTrip = e.target.value; return render(); }
  if (e.target.id === 'auBy' || e.target.id === 'auWhat') { S[e.target.id] = e.target.value; await loadAudit().catch(err => toast(err.message)); return render(); }
  if (e.target.id === 'ptSel') { S.peopleT = e.target.value; return render(); }
  if (e.target.id === 'detailSel') { if (!e.target.value) return; S.peopleF = '전체'; S.peopleT = '전체'; await run(() => loadDetail(e.target.value)); return render(); }
  const t = e.target, f = S.form;
  if (t.id === 'payYear') { S.payYear = Number(t.value); S.pay = null; render(); await run(loadPay); return render(); }
  if (t.id === 'payOn') { S.payOn = t.value; return; }
  if (t.dataset.paysel) { t.checked ? S.paySel.add(t.dataset.paysel) : S.paySel.delete(t.dataset.paysel); return render(); }
  if (t.id === 'payAll') { S.pay.filter(c => !c.paid_on).forEach(c => t.checked ? S.paySel.add(c.id) : S.paySel.delete(c.id)); return render(); }
  if (f && t.id === 'f_rally') { f.rally = t.checked; return render(); }
  if (f && t.id?.startsWith('f_')) {   // 날짜·목적을 바꾸면 출장명 다시 그림
    f[t.id.slice(2)] = t.value;
    if (t.id === 'f_start' && (!f.end || f.end < f.start)) f.end = f.start;
    return render();
  }
  if (t.id === 'impFile' && t.files?.[0]) {
    const rows = await run(() => readSheet(t.files[0])); if (!rows) return;
    S.impRows = rows; S.impText = rows.slice(0, 2000).map(r => [r.emp_no, r.name, r.branch].join('\t')).join('\n');
    return previewImport();
  }
  if (t.dataset.pick === 'form') { f.match[+t.dataset.i].pick = t.value; return pickRefresh('form'); }
  if (t.dataset.pick === 'dlg') { S.dlgMatch[+t.dataset.i].pick = t.value; return; }
  if (t.id === 'copySel') {
    const src = S.trips.find(x => x.id === t.value); if (!src) { S.form = newForm(); return render(); }
    const det = await run(() => api('admin.trip', { trip_id: src.id })); if (!det) return;
    S.form = newForm(src);
    S.form.match = matchPaste(det.people.map(p => p.emp_no).join('\n'));
    render(); toast('복사했어요. 날짜만 고르면 돼요.'); $('f_start')?.focus();
  }
});

async function makeTrip() {
  const f = S.form;
  const ab = f.kind === '국외';
  if (ab) {
    f.destination = [f.country.trim(), f.city.trim()].filter(Boolean).join(' ');
    if (!f.country.trim() || !f.grade || !(Number(String(f.fx).replace(/,/g, '')) > 100)) return toast('국외 출장은 나라·등급·환율을 넣어 주세요.');
  }
  if (!f.purpose.trim() || !f.destination.trim() || !f.start) return toast('목적·출장지·기간을 넣어 주세요.');
  if (f.match.some(x => x.hits.length > 1 && !x.pick)) return toast('같은 이름인 사람을 골라 주세요.');
  const members = f.match.filter(x => x.pick).map(x => x.pick);
  if (!members.length && !confirm('대상자 없이 출장을 만들까요? 나중에 더할 수 있어요.')) return;
  const miss = f.match.filter(x => !x.hits.length).map(x => x.raw);
  const r = await run(() => api('admin.create_trip', { purpose: f.purpose.trim(), destination: f.destination.trim(), start_date: f.start, end_date: f.end || f.start, deadline: f.deadline || null, members: members.join('\n'),
    abroad: ab ? { country: f.country.trim(), city: f.city.trim(), grade: f.grade, fx: String(f.fx).replace(/,/g, '') } : null, rally: !ab && !!f.rally }));
  if (!r) return;
  toast(`'${r.trip.name}' 만들었어요 · 대상자 ${r.added}명${miss.length ? ` · 명단에 없는 ${miss.length}명은 빠짐` : ''}`);
  S.form = newForm(); await loadTrips(); await loadDetail(r.trip.id); S.tab = 'detail'; render(); scrollTo(0, 0);
}
function addMembersDialog() {
  const dlg = $('dlg'); S.dlgMatch = [];
  dlg.innerHTML = `<h3>대상자 추가</h3><div class="field"><span>이름이나 사번을 입력하고 목록에서 고르세요</span>${pickerHtml('dlg', S.dlgMatch)}</div>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">추가</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal();
  $('pk_dlg').focus();
  $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = async () => {
    const ids = S.dlgMatch.filter(x => x.pick).map(x => x.pick); if (!ids.length) return toast('추가할 사람이 없어요.');
    const r = await run(() => api('admin.add_members', { trip_id: S.detail.trip.id, members: ids.join('\n') }));
    if (r) { toast(`${r.added}명 추가했어요`); dlg.close(); reload(); }
  };
}
function tripEditDialog(t) {
  if (!t) return;
  const dlg = $('dlg'), has = Object.values(t.counts || {}).reduce((a, b) => a + b, 0) > 0;
  dlg.innerHTML = `<h3>출장 수정</h3>
    <label class="field"><span>출장 목적</span><input class="in" id="eP" maxlength="100" value="${esc(t.purpose)}"></label>
    <label class="field"><span>출장지</span><input class="in" id="eD" maxlength="60" value="${esc(t.destination)}"></label>
    <div class="row2"><label class="field"><span>시작일</span><input class="in" type="date" id="eS" value="${esc(t.start_date)}" ${has ? 'disabled' : ''}></label>
      <label class="field"><span>종료일</span><input class="in" type="date" id="eE" value="${esc(t.end_date)}" ${has ? 'disabled' : ''}></label></div>
    ${has ? '<p class="k" style="margin:0">청구가 들어온 출장은 기간을 바꿀 수 없어요.</p>' : ''}
    <label class="field"><span>청구 마감일</span><input class="in" type="date" id="eL" value="${esc(t.deadline || '')}"></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">저장</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal(); $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = async () => {
    const b = { trip_id: t.id, purpose: $('eP').value, destination: $('eD').value, deadline: $('eL').value };
    if (!has) Object.assign(b, { start_date: $('eS').value, end_date: $('eE').value || $('eS').value });
    if (await run(() => api('admin.update_trip', b), '저장했어요')) { dlg.close(); S.tpick = []; if (S.sel === t.id) await run(() => loadDetail(t.id)); reload(); }
  };
}
function deadlineDialog() {
  const dlg = $('dlg'), t = S.detail.trip;
  dlg.innerHTML = `<h3>마감일 변경</h3><label class="field"><span>청구 마감일 (비우면 종료일 + 14일)</span><input class="in" type="date" id="dlgDl" value="${esc(t.deadline || '')}"></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">저장</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal(); $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = async () => { if (await run(() => api('admin.update_trip', { trip_id: t.id, deadline: $('dlgDl').value }), '저장했어요')) { dlg.close(); reload(); } };
}
// 알림 문구 (카카오톡·문자로 보내기)
const dlText = t => { const d = t.deadline || addDays(t.end_date, 14); const [, m, dd] = d.split('-').map(Number); return `${m}월 ${dd}일`; };
function remindMsg() {
  const t = S.detail.trip, miss = S.detail.people.filter(p => !p.claim);
  return `[출장 여비 청구 안내]\n'${t.name}' 출장 여비를 아직 청구하지 않으셨어요.\n마감: ${dlText(t)}까지\n대상: ${miss.map(p => p.name).join(', ')}\n\n앱에서 청구해 주세요: ${appUrl()}\n(처음이면 [가입하기]에서 사번·이름으로 가입)`;
}
function fixMsg(p) {
  const t = S.detail.trip;
  return `[출장 여비 보완요청]\n${p.name} 님, '${t.name}' 여비 청구에 보완요청이 있어요.\n내용: ${p.claim.fix_memo}\n\n앱에서 고쳐서 다시 제출해 주세요: ${appUrl()}`;
}
function msgDialog(title, text) {
  const dlg = $('dlg');
  dlg.innerHTML = `<h3>${esc(title)}</h3><p class="k" style="margin:0 0 8px">복사해서 카카오톡·문자로 보내세요.</p><textarea class="in" id="msgText" style="min-height:190px">${esc(text)}</textarea>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">복사</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal(); $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = () => { copy($('msgText').value, '복사했어요'); dlg.close(); };
}
// ── 담당자 수정: 구간·금액·사진을 직접 고치고 사유를 남김 (청구서 PDF를 다시 만들고 처리 기록에 남음) ──
const T_NAME = { KTX: 'KTX·기차', 버스: '고속·시외버스', 자차: '자가용', 조합차량: '조합·법인 차량', 동승: '개인 차량 동승', 도보: '도보' };
async function shrinkBlob(src, rotate = 0) {   // 사진을 긴 변 1100px JPEG로 (회전할 때도 씀)
  const bmp = await createImageBitmap(src);
  const k = Math.min(1, 1100 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); [c.width, c.height] = rotate % 180 ? [h, w] : [w, h];
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(rotate * Math.PI / 180); g.drawImage(bmp, -w / 2, -h / 2, w, h);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.68));
}
async function upTmp(blob) {
  const path = `tmp/${S.me.emp_no}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await sb.storage.from('claims').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('사진을 올리지 못했습니다: ' + error.message);
  return path;
}
async function editDialog(id, name) {
  const v = await run(() => api('claim', { claim_id: id })); if (!v) return;
  const c = v.claim, ab = c.category === '국외', E = { rows: c.rows.map(r => ({ ...r, daily: ab ? r.daily : r.dailyManual ?? '' })), files: c.claim_files.map(f => ({ ...f, del: false })), add: [] };
  const dlg = $('dlg'); dlg.classList.add('wide');
  const num = (k, i, val, w = 80) => `<input class="in r" data-er="${i}" data-k="${k}" value="${esc(val ?? '')}" inputmode="decimal" style="width:${w}px">`;
  const txt = (k, i, val) => `<input class="in" data-er="${i}" data-k="${k}" value="${esc(val ?? '')}">`;
  const draw = () => {
    dlg.innerHTML = `<h3>${esc(name)} 님 청구 내용 수정</h3>
      <p class="k">고친 뒤 저장하면 금액을 규정대로 다시 계산하고 청구서 PDF를 새로 만들어요. 수정 사유와 바뀐 금액은 처리 기록·직원 화면·PDF에 남아요. 자가용 운임은 거리 × 유류대로 자동 계산돼요. 일비 칸을 비우면 자동이에요.</p>
      ${ab ? `<div class="scroll"><table class="edit"><tr><th>날짜</th><th>내용</th><th class="n">교통비</th><th class="n">일비</th><th class="n">식비</th><th class="n">숙박비</th></tr>
      ${E.rows.map((r, i) => `<tr><td>${md(r.date)}</td><td>${esc(r.abroadFare ? r.origin : (r.usd ? `일비 $${r.usd.daily} · 식비 $${r.usd.meal} · 숙박 $${r.usd.lodging}` : ''))}</td>
        <td>${r.abroadFare ? num('fare', i, r.fare || r.etc) : ''}</td><td>${r.abroadFare ? '' : num('daily', i, r.daily)}</td><td>${r.abroadFare ? '' : num('meal', i, r.meal)}</td><td>${r.abroadFare ? '' : num('lodging', i, r.lodging)}</td></tr>`).join('')}</table></div>
      <p class="k">국외 청구는 원화 금액을 그대로 고쳐요 (자동 다시 계산 없음).</p>` : `<div class="scroll"><table class="edit"><tr><th>날짜</th><th>출발</th><th>경유</th><th>도착</th><th>교통</th><th class="n">km</th><th class="n">운임</th><th class="n">일비</th><th class="n">끼니</th><th>숙박 지역</th><th class="n">숙박비</th><th class="n">기타</th></tr>
      ${E.rows.map((r, i) => `<tr><td>${md(r.date)}</td><td>${txt('origin', i, r.origin)}</td><td>${txt('waypoint', i, r.waypoint)}</td><td>${txt('destination', i, r.destination)}</td>
        <td><select class="in" data-er="${i}" data-k="transport"><option value="">없음</option>${TRANSPORTS.map(t => `<option value="${t}" ${r.transport === t ? 'selected' : ''}>${T_NAME[t] || t}</option>`).join('')}</select></td>
        <td>${num('km', i, r.km, 70)}</td><td>${r.transport === '자차' ? `<span class="k">자동</span>` : num('fare', i, r.fare)}</td><td>${num('daily', i, r.daily, 70)}</td>
        <td><select class="in" data-er="${i}" data-k="meals">${[0, 1, 2, 3].map(n => `<option ${Number(r.meals) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
        <td><select class="in" data-er="${i}" data-k="lodgingType"><option value="">없음</option>${Object.entries(LODGING_TYPES).map(([k, x]) => `<option value="${k}" ${r.lodgingType === k ? 'selected' : ''}>${x.label}</option>`).join('')}</select></td>
        <td>${num('lodging', i, r.lodging)}</td><td>${num('etc', i, r.etc, 70)}</td></tr>`).join('')}</table></div>`}
      <h4 style="margin:14px 0 6px">사진 (영수증 ${RULES.MAX_PHOTOS}장까지)</h4>
      <div class="ethumbs">${E.files.map((f, i) => `<div class="et ${f.del ? 'del' : ''}"><a href="${esc(f.url)}" target="_blank" rel="noopener"><img src="${esc(f.url)}" alt="${esc(f.name)}"></a>
          <span class="k">${f.kind === 'route' ? `경로 증빙 · ${(f.row_index ?? 0) + 1}번 구간` : esc(f.name)}</span>
          <span class="acts">${f.del ? `<button type="button" class="lk2" data-fdel="${i}">삭제 취소</button>` : `<button type="button" class="lk2" data-frot="${i}">↻ 회전</button><button type="button" class="lk2 bad" data-fdel="${i}">삭제</button>`}</span></div>`).join('')}
        ${E.add.map((a, i) => `<div class="et new"><img src="${esc(a.url)}" alt=""><span class="k">새로 추가 · ${esc(a.name)}</span><span class="acts"><button type="button" class="lk2 bad" data-adel="${i}">빼기</button></span></div>`).join('')}</div>
      <label class="btn ghost sm" style="margin-top:8px">+ 영수증 사진 추가<input type="file" accept="image/*" multiple class="sr" id="eAdd"></label>
      <label class="field" style="margin-top:12px"><span>수정 사유 (필수 · 직원 화면과 청구서에 보여요)</span><input class="in" id="eReason" maxlength="200" placeholder="예: 운임을 승차권 금액 31,200원으로 정정"></label>
      <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="eGo">저장하고 PDF 다시 만들기</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  };
  draw(); dlg.showModal();
  dlg.onclose = () => { dlg.onclick = dlg.oninput = dlg.onchange = dlg.onclose = null; dlg.classList.remove('wide'); };
  dlg.oninput = e => { const t = e.target; if (t.dataset.er != null) E.rows[+t.dataset.er][t.dataset.k] = t.value; };
  dlg.onchange = async e => {
    const t = e.target;
    if (t.dataset.er != null) { E.rows[+t.dataset.er][t.dataset.k] = t.value; if (t.dataset.k === 'transport') { const r = $('eReason').value; draw(); $('eReason').value = r; } return; }
    if (t.id === 'eAdd' && t.files?.length) {
      const r = $('eReason').value;
      for (const file of [...t.files]) {
        if (E.files.filter(f => !f.del && f.kind === 'receipt').length + E.add.length >= RULES.MAX_PHOTOS) { toast(`영수증은 ${RULES.MAX_PHOTOS}장까지예요`); break; }
        const blob = await run(() => shrinkBlob(file)); if (!blob) break;
        const path = await run(() => upTmp(blob)); if (!path) break;
        E.add.push({ path, kind: 'receipt', name: '담당자 추가 영수증', url: URL.createObjectURL(blob) });
      }
      draw(); $('eReason').value = r;
    }
  };
  dlg.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const keep = () => { const r = $('eReason')?.value || ''; draw(); $('eReason').value = r; };
    if (b.id === 'dlgX') { dlg.close(); dlg.classList.remove('wide'); return; }
    if (b.dataset.fdel) { const f = E.files[+b.dataset.fdel]; f.del = !f.del; return keep(); }
    if (b.dataset.adel) { E.add.splice(+b.dataset.adel, 1); return keep(); }
    if (b.dataset.frot) {   // 돌린 사진을 새로 올리고 원래 사진은 지움
      const f = E.files[+b.dataset.frot];
      const blob = await run(async () => shrinkBlob(await (await fetch(f.url)).blob(), 90)); if (!blob) return;
      const path = await run(() => upTmp(blob)); if (!path) return;
      f.del = true; E.add.push({ path, kind: f.kind, row: f.row_index, name: f.name, url: URL.createObjectURL(blob) });
      return keep();
    }
    if (b.id === 'eGo') {
      const reason = $('eReason').value.trim(); if (!reason) { toast('수정 사유를 적어 주세요.'); $('eReason').focus(); return; }
      b.disabled = true;
      const r = await run(() => api('admin.edit_claim', { claim_id: id, reason, rows: E.rows,
        remove: E.files.filter(f => f.del).map(f => f.id), add: E.add.map(({ url: _u, ...a }) => a) }));
      b.disabled = false;
      if (!r) return;
      dlg.close(); dlg.classList.remove('wide');
      toast('수정했어요 · ' + r.diff.join(', '));
      await reload();
    }
  };
}

// ══ 검토 창: 청구 1건을 구간별 증빙 사진과 나란히 보고 확인 (구간 확인은 필수) ══
const RV = { queue: [], c: null, row: 0, pic: 0, rot: 0, zoom: 1, quick: null };
const rvRoot = () => $('rvRoot') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'rvRoot' }));
const legName = r => (r.transport === '자차' ? '자가용' + (r.road ? ` · ${r.road === '고속도로' ? '하이패스' : '주유'}` : '') : T_NAME[r.transport] || r.transport || '이동 없음');
const legFare = r => (r.transport === '자차' ? r.carFare ?? r.fare : r.fare) || 0;
const rowFiles = (c, i) => c.files.filter(f => f.row_index === i);
function rowHints(c, i) {
  const r = c.rows[i], h = [];
  if (r.transport === 'KTX' || r.transport === '버스') h.push(`승차권·영수증 금액이 운임 ${won(r.fare)}원과 같은지, 날짜(${md(r.date)})·구간이 맞는지`);
  if (r.transport === '자차' && r.road === '고속도로') h.push(r.proofWith != null ? `${r.proofWith + 1}번 구간 사진에 이 구간 하이패스 내역도 함께 있는지` : `하이패스·통행영수증이 ${md(r.date)} ${esc(r.origin)} → ${esc(r.destination)} 구간인지`);
  if (r.transport === '자차' && r.road === '국도') h.push('주유 영수증 날짜·주유소가 출장일·이동 경로와 맞는지 (주유 영수증은 다른 구간에 있을 수 있어요)');
  if (c.files.some(f => f.kind === 'route' && f.row_index === i)) h.push(`길찾기 거리와 달라 올린 경로 증빙(네비 캡처)의 거리가 청구 거리 ${r.km}km와 맞는지`);
  if (c.files.some(f => f.kind === 'base' && f.row_index === i)) h.push(`직원이 넣은 같은 구간 ${esc(r.baseKind || '열차·버스')} 요금 ${won(r.baseFare)}원이 캡처 화면과 같은지`);
  if (Number(r.etc) > 0) h.push(`통행료·주차비 영수증 합계가 ${won(r.etc)}원인지`);
  if (Number(r.lodging) > 0) h.push(`숙박 영수증 금액 ${won(r.lodging)}원과 숙박일(${md(r.date)})이 맞는지${r.lodgingReason ? ` · 상한 초과 사유: ${esc(r.lodgingReason)}` : ''}`);
  if (r.abroadFare) h.push(`영수증 금액이 ${won(r.fare || r.etc)}원인지`);
  return h;
}
function rvPics(c, i) {   // 이 구간 사진 + (함께 증빙한 앞 구간 사진) + 구간 미지정 사진
  const r = c.rows[i], own = rowFiles(c, i);
  const shared = r.proofWith != null ? rowFiles(c, r.proofWith).map(f => ({ ...f, cap: `${r.proofWith + 1}번 구간 사진 (함께 증빙)` })) : [];
  const fuel = r.road === '국도' && !own.length ? c.rows.flatMap((x, j) => (j !== i && x.road === '국도' ? rowFiles(c, j).map(f => ({ ...f, cap: `${j + 1}번 구간 주유 영수증` })) : [])) : [];
  const loose = c.files.filter(f => f.row_index == null).map(f => ({ ...f, cap: '구간 미지정 · ' + f.name }));
  const lab = f => f.kind === 'route' ? '경로 증빙' : f.kind === 'base' ? '기준 요금 화면' : f.name;
  return [...own.map(f => ({ ...f, cap: `${i + 1}번 구간 · ${lab(f)}` })), ...shared, ...fuel, ...loose];
}
const rvLeft = c => c.need.filter(i => !c.checks[i]);
const rvCar = c => (c.flags || []).includes('자가용 실비 · 사유 판단');
// ── 전일 숙박: 사유를 보고 인정(숙박비 지급) / 불인정(숙박비 제외) ──
const prePend = c => !!c.pre_night && !c.pre_night.decision && (c.rows || []).some(r => r.preNight);
function preBox(c, open) {
  const p = c.pre_night, r = (c.rows || []).find(x => x.preNight);
  if (!p || !r) return '';
  const amt = Number(r.preLodging ?? r.lodging) || 0, dec = p.decision;
  return `<div class="carcmp2"><b>전일 숙박 ${md(p.date)}</b> · 숙박비 ${won(amt)}원 <span class="k">(전일 숙박은 숙박비만, 일비·식비 없음)</span>
    <div class="why">사유: ${esc(p.reason || '(없음)')}</div>
    ${dec ? `<div class="k">현재: ${dec === 'ok' ? '전일 숙박 인정' : '불인정 (숙박비 제외)'}</div>` : ''}
    ${open ? `<div class="acts">${dec !== 'ok' ? `<button type="button" class="btn sm" data-pre="ok" data-cid="${c.id}">전일 숙박 인정</button>` : ''}
      ${dec !== 'no' ? `<button type="button" class="btn line sm" style="color:var(--bad);border-color:var(--bad)" data-pre="no" data-cid="${c.id}">불인정 (숙박비 제외)</button>` : ''}</div>` : ''}</div>`;
}
function rvHtml() {
  const c = RV.c, open = c.status === '제출', i = RV.row, r = c.rows[i], pics = rvPics(c, i), p = pics[RV.pic] || null;
  const pos = RV.queue.indexOf(c.id), t = c.totals || {}, left = rvLeft(c), car = rvCar(c);
  const flags = (c.flags || []).map(x => `<span class="badge ${String(x).startsWith('참고:') ? 'b-mute' : 'b-due'}">${esc(x)}</span>`).join(' ');
  const chk = j => !c.need.includes(j) ? '<span class="chk auto">증빙 없음</span>' : c.checks[j] ? '<span class="chk done">✓ 확인</span>' : '<span class="chk todo">○ 미확인</span>';
  const leg = (x, j) => `<tr data-rvrow="${j}" class="${j === i ? 'sel' : ''}${curT() !== '전체' && x.transport === curT() && isMove(x) ? ' tf' : ''}"><td>${j + 1}</td><td>${md(x.date)}</td>
    <td>${esc(x.origin)}${x.waypoint ? ` → ${esc(x.waypoint)}` : ''}${x.origin !== x.destination || x.waypoint ? ` → ${esc(x.destination)}` : ''}<br><span class="k">${esc(legName(x))}${x.km ? ` · ${x.km}km` : ''}${Number(x.lodging) > 0 ? ` · 숙박 ${won(x.lodging)}원` : ''}${Number(x.etc) > 0 ? ` · 기타 ${won(x.etc)}원` : ''}</span></td>
    <td class="n">${legFare(x) ? won(legFare(x)) + '원' : '-'}</td><td>${chk(j)}</td></tr>`;
  const done = !!c.checks[i], need = c.need.includes(i);
  return `<div class="rvdim" data-rvclose="1"></div><aside class="drawer" role="dialog" aria-label="청구 검토">
    <div class="dh"><h2>${esc(c.name)} <span class="k">${esc(c.emp_no)}</span></h2><span class="meta">${esc(c.branch || '')} · ${esc(c.category || '')} · <b>${won(t.total)}원</b></span>
      <span class="badge ${STATUS[c.status]}">${c.status === '제출' ? '확인 대기' : esc(c.status)}</span>
      ${curT() !== '전체' ? `<span class="pill">${esc(T_NAME[curT()] || curT())}만 보는 중</span>` : ''}<span class="nav">${pos >= 0 ? `확인 대기 ${RV.queue.length}건 중 ${pos + 1}번째 <button type="button" class="btn line sm" data-rvgo="-1" ${pos <= 0 ? 'disabled' : ''}>‹ 이전</button><button type="button" class="btn line sm" data-rvgo="1" ${pos >= RV.queue.length - 1 ? 'disabled' : ''}>다음 ›</button>` : ''}
        <button type="button" class="btn ghost sm" data-rvclose="1" aria-label="닫기">✕</button></span>
      ${flags ? `<div style="flex-basis:100%">${flags}</div>` : ''}</div>
    <div class="dbody">
      <div class="rcard"><h3>구간 <span class="k">· 누르면 오른쪽에 그 구간 증빙이 나와요</span></h3>
        <div class="scroll"><table class="legs"><tr><th>#</th><th>날짜</th><th>구간</th><th class="n">운임</th><th>증빙</th></tr>${c.rows.map(leg).join('')}</table></div>
        ${carBox(c, c.name)}
        ${preBox(c, open)}
        <div class="sum"><div>운임<b>${won(t.fare)}</b></div><div>일비<b>${won(t.daily)}</b></div><div>식비<b>${won(t.meal)}</b></div><div>숙박<b>${won(t.lodging)}</b></div><div>기타<b>${won(t.etc)}</b></div><div class="tot">합계<b>${won(t.total)}</b></div></div>
        ${c.fare_reason && !/^[1-5]\./.test(c.fare_reason) ? `<div class="k">운임 청구 사유: ${esc(c.fare_reason)}</div>` : ''}
        ${c.notes ? `<div class="k">${esc(c.notes).replace(/\n/g, '<br>')}</div>` : ''}
        ${c.fix_memo ? `<div class="note bad">보완요청: ${esc(c.fix_memo)}</div>` : ''}
        <details class="k"><summary>처리 기록</summary>${(c.history || []).map(h => `${new Date(h.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ${esc(h.what)}`).join('<br>')}</details>
      </div>
      <div class="rcard"><h3>${i + 1}번 구간 증빙 · ${md(r.date)} ${esc(r.origin)} → ${esc(r.destination)}</h3>
        <div class="viewer">${p ? `<img src="${esc(p.url)}" alt="${esc(p.cap)}" style="transform:rotate(${RV.rot}deg) scale(${RV.zoom})">
          <div class="vtools"><button type="button" data-rvz="1">확대</button><button type="button" data-rvz="-1">축소</button><button type="button" data-rvrot="1">↻ 회전</button><a href="${esc(p.url)}" target="_blank" rel="noopener">원본</a></div>
          <div class="vcap">${esc(p.cap)}</div>` : `<div class="empty">${c.archived ? '마감하면서 원본 사진을 정리했어요. 증빙은 PDF에서 보세요.' : need ? '이 구간에 올린 사진이 없어요.' : '이 구간은 확인할 증빙이 없어요.'}</div>`}</div>
        ${need ? `<button type="button" class="bigchk ${done ? 'on' : ''}" data-rvchk="${i}" ${open ? '' : 'disabled'}><span class="box">${done ? '✓' : ''}</span>${done ? '이 구간 증빙을 확인했어요' : '이 구간 증빙을 확인했어요 (누르면 체크)'}</button>` : ''}
        ${pics.length > 1 ? `<div class="thumbs">${pics.map((f, k) => `<button type="button" data-rvpic="${k}" aria-pressed="${k === RV.pic}" title="${esc(f.cap)}"><img src="${esc(f.url)}" alt="${esc(f.cap)}"></button>`).join('')}</div>` : ''}
        ${rowHints(c, i).length ? `<div class="hint"><b>확인할 것</b><ul>${rowHints(c, i).map(x => `<li>${x}</li>`).join('')}</ul></div>` : ''}
        ${r.km ? '<div class="k">경로 지도는 청구서 PDF에 들어 있어요.</div>' : ''}
      </div>
    </div>
    <div class="dfoot">
      ${open || c.status === '확인완료' ? `<button type="button" class="btn line sm" style="color:var(--bad)" data-rvfix="1">보완요청</button>` : ''}
      ${!c.archived && !c.paid_on && c.status !== '마감' ? '<button type="button" class="btn line sm" data-rvedit="1">내용 수정</button>' : ''}
      ${c.pdf ? `<button type="button" class="btn line sm" data-rvpdf="1">PDF 받기</button>` : ''}
      <span class="grow">${open ? `${c.need.length ? `구간 확인 ${c.need.length - left.length}/${c.need.length}` : '확인할 구간 증빙 없음'}${car ? ' · <b>자가용 판단 필요</b>' : ''}${prePend(c) ? ' · <b>전일 숙박 판단 필요</b>' : ''}${left.length ? ` · 남은 구간 ${left.map(x => x + 1).join(', ')}번` : ''}` : c.status === '보완요청' ? '보완요청 보냄 · 직원이 고쳐서 다시 내면 확인 대기로 돌아와요' : '처리됨'}</span>
      ${open ? `<button type="button" class="btn" data-rvok="1" ${left.length || car || prePend(c) ? 'disabled' : ''}>확인완료${RV.queue.length > 1 ? ' 후 다음 사람 →' : ''}</button>` : ''}
    </div></aside>`;
}
function rvDraw() { if (!RV.c && RV.quick) return qDraw(); rvRoot().innerHTML = RV.c ? rvHtml() : ''; document.body.style.overflow = RV.c || RV.quick ? 'hidden' : ''; }
async function rvLoad(id) {
  const r = await run(() => api('admin.review', { claim_id: id })); if (!r?.claims?.[0]) return false;
  const c = r.claims[0], first = c.need.find(j => !c.checks[j]);
  Object.assign(RV, { c, row: first ?? c.need[0] ?? 0, pic: 0, rot: 0, zoom: 1 }); rvDraw(); return true;
}
function rvQueue() { const TF = S.peopleT; return (S.detail?.people || []).filter(p => p.claim?.status === '제출' && (TF === '전체' || transOf(p.claim).includes(TF))).sort((a, b) => T_ORDER.indexOf(transOf(a.claim)[0]) - T_ORDER.indexOf(transOf(b.claim)[0])).map(p => p.claim.id); }
async function openReview(id) { RV.queue = rvQueue(); RV.quick = null; await rvLoad(id); }
async function rvNext(doneId) {   // 처리한 사람은 줄에서 빼고 다음 사람으로
  const k = RV.queue.indexOf(doneId); RV.queue = RV.queue.filter(x => x !== doneId);
  const next = RV.queue[Math.min(Math.max(k, 0), RV.queue.length - 1)];
  reload();
  if (next) return rvLoad(next);
  RV.c = null; rvDraw(); toast('확인 대기 청구를 모두 처리했어요');
}
function rvClose() { RV.c = null; RV.quick = null; rvDraw(); reload(); }
async function carDecide(cid, decision, name, amt, box) {
  const actual = decision === 'actual', fares = {};
  let extra = 0;
  for (const el of box?.querySelectorAll('[data-cfare]') || []) { const v = Number(String(el.value).replace(/[,\s원]/g, '')) || 0; if (v > 0) { fares[el.dataset.cfare] = v; extra += v; } else if (!actual) { el.focus(); toast('못 찾은 구간의 열차·버스 요금을 넣어 주세요.'); return null; } }
  const total = Number(amt) + (actual ? 0 : extra);
  if (!confirm(`${name} 님 자가용 운임을 ${actual ? '실비' : '같은 구간 열차·버스 요금'}(약 ${won(total)}원)으로 지급할까요?\n운임이 바뀌고 청구서 PDF를 다시 만들어요.`)) return null;
  return run(() => api('admin.car_decision', { claim_id: cid, decision, fares }), actual ? '실비 지급으로 바꾸고 PDF를 다시 만들었어요' : '열차·버스 요금으로 바꾸고 PDF를 다시 만들었어요');
}
// ── 보완요청: 구간·사유를 눌러 문장을 만들고 보냄 ──
const FIX_REASONS = ['영수증 사진이 흐려요', '승차권·영수증이 없어요', '갈 때 하이패스 내역이 없어요', '올 때 하이패스 내역이 없어요', '주유 영수증이 없어요', '금액이 영수증과 달라요', '날짜가 출장일과 달라요', '숙박 영수증이 없어요'];
function fixDialog(id, name, rows = null, after = null, tripName = '') {
  const dlg = $('dlg'), pick = { rows: new Set(), why: new Set() };
  const memo = () => {
    const where = [...pick.rows].sort((a, b) => a - b).map(j => `${j + 1}번 구간(${md(rows[j].date)} ${rows[j].origin}→${rows[j].destination})`).join(', ');
    const why = [...pick.why].join(', ');
    return [where, why].filter(Boolean).join(': ') + (why ? '. 고쳐서 다시 제출해 주세요.' : '');
  };
  dlg.innerHTML = `<h3>${esc(name)} 님에게 보완요청</h3>
    ${rows?.length ? `<div class="field"><span>어느 구간인가요?</span><div class="chips">${rows.map((r, j) => `<button type="button" data-fr="${j}" aria-pressed="false">${j + 1}. ${md(r.date)} ${esc(r.origin)}→${esc(r.destination)}</button>`).join('')}</div></div>` : ''}
    <div class="field"><span>무엇이 문제인가요?</span><div class="chips">${FIX_REASONS.map(x => `<button type="button" data-fw="${esc(x)}" aria-pressed="false">${esc(x)}</button>`).join('')}</div></div>
    <label class="field"><span>직원에게 보낼 내용 (직원 앱에 그대로 보여요 · 직접 고쳐도 돼요)</span><textarea class="in" id="fixMemo" placeholder="예: 10/16 통행료 영수증을 올려 주세요"></textarea></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn bad" id="fixGo">보완요청 보내기${after ? ' (다음 사람으로)' : ''}</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal();
  let typed = false;
  dlg.oninput = e => { if (e.target.id === 'fixMemo') typed = true; };
  dlg.onclose = () => { dlg.onclick = dlg.oninput = dlg.onclose = null; };
  dlg.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fr != null || b.dataset.fw != null) {
      const set = b.dataset.fr != null ? pick.rows : pick.why, v = b.dataset.fr != null ? +b.dataset.fr : b.dataset.fw;
      set.has(v) ? set.delete(v) : set.add(v); b.setAttribute('aria-pressed', set.has(v));
      if (!typed) $('fixMemo').value = memo();
      return;
    }
    if (b.id === 'dlgX') return dlg.close();
    if (b.id === 'fixGo') {
      const m = $('fixMemo').value.trim(); if (!m) return toast('내용을 적거나 사유를 눌러 주세요.');
      b.disabled = true;
      const ok = await run(() => api('admin.set_status', { claim_id: id, status: '보완요청', memo: m }));
      b.disabled = false; if (!ok) return;
      const tn = tripName || S.detail?.trip?.name || '출장';
      await copy(`[출장 여비 보완요청]\n${name} 님, '${tn}' 여비 청구에 보완요청이 있어요.\n내용: ${m}\n\n앱에서 고쳐서 다시 제출해 주세요: ${appUrl()}`, '보완요청을 보냈어요 · 직원에게 보낼 알림 문구를 복사했어요');
      dlg.close();
      if (after) after(); else reload();
    }
  };
}
// ── 사진으로 빠르게 확인: 자동 검토에 걸린 것이 없는 청구를 카드로 훑어보고 확인완료 ──
async function openQuick() {
  const d = S.detail, dl = d.trip.deadline || addDays(d.trip.end_date, 14);
  const TF = S.peopleT, ids = d.people.filter(p => p.claim?.status === '제출' && !blocking(p.claim.flags).length && !lateOf(p.claim, dl) && (TF === '전체' || transOf(p.claim).includes(TF))).map(p => p.claim.id);
  return quickOf(ids);
}
async function quickOf(ids) {
  if (!ids.length) return toast('바로 확인 가능한 청구가 없어요.');
  const r = await run(() => api('admin.review', { claim_ids: ids.slice(0, 40) })); if (!r) return;
  RV.c = null; RV.quick = { list: r.claims, done: new Set() }; qDraw();
}
function qDraw() {
  const Q = RV.quick; if (!Q) return rvDraw();
  const left = Q.list.filter(c => !Q.done.has(c.id));
  const card = c => { const pics = c.files.slice(0, 3), t = c.totals || {}, done = Q.done.has(c.id);
    const kinds = [...new Set(c.rows.filter(x => x.transport).map(legName))].join(', ') || '이동 없음';
    return `<div class="fcard ${done ? 'done' : ''}"><div class="top"><span>${esc(c.name)} · ${esc(c.branch || '')}</span><span>${won(t.total)}원</span></div>
      <div class="k">${esc(kinds)} · 사진 ${c.files.length}장</div>
      <div class="ph">${pics.length ? pics.map(f => `<a href="${esc(f.url)}" target="_blank" rel="noopener" title="${esc(f.name)}"><img src="${esc(f.url)}" alt="${esc(f.name)}"></a>`).join('') : '<div class="none">증빙 사진 없음</div>'}</div>
      <div class="acts">${done ? '<span class="chk done">✓ 확인완료</span>' : `<button type="button" class="btn sm" data-qok="${c.id}">✓ 확인완료</button><button type="button" class="btn line sm" data-qmore="${c.id}">자세히</button><button type="button" class="btn line sm" style="color:var(--bad)" data-qfix="${c.id}">보완요청</button>`}</div></div>`; };
  rvRoot().innerHTML = `<div class="rvdim" data-rvclose="1"></div><aside class="drawer" role="dialog" aria-label="사진으로 빠르게 확인">
    <div class="dh"><h2>사진으로 빠르게 확인</h2>${curT() !== '전체' ? `<span class="pill">${esc(T_NAME[curT()] || curT())}만</span>` : ''}<span class="meta">바로 확인 가능 ${Q.list.length}건 · 사진과 금액만 보고 확인완료 · 이상하면 [자세히]</span>
      <span class="nav">${left.length ? `<button type="button" class="btn sm" data-qall="1">남은 ${left.length}건 모두 확인완료</button>` : ''}<button type="button" class="btn ghost sm" data-rvclose="1" aria-label="닫기">✕</button></span></div>
    <div class="dbody one"><div class="flipgrid">${Q.list.map(card).join('')}</div></div><div></div></aside>`;
  document.body.style.overflow = 'hidden';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-rvclose],[data-rvrow],[data-rvpic],[data-rvz],[data-rvrot],[data-rvchk],[data-rvgo],[data-rvok],[data-rvfix],[data-rvedit],[data-rvpdf],#rvRoot [data-car],#rvRoot [data-pre],[data-qok],[data-qmore],[data-qfix],[data-qall]');
  if (!b || !$('rvRoot')?.contains(b)) return;
  const c = RV.c, ds = b.dataset;
  if (ds.rvclose) return RV.c && RV.quick ? (RV.c = null, qDraw()) : rvClose();
  if (ds.rvrow != null) { Object.assign(RV, { row: +ds.rvrow, pic: 0, rot: 0, zoom: 1 }); return rvDraw(); }
  if (ds.rvpic != null) { Object.assign(RV, { pic: +ds.rvpic, rot: 0, zoom: 1 }); return rvDraw(); }
  if (ds.rvz) { RV.zoom = Math.min(3, Math.max(1, RV.zoom + 0.5 * ds.rvz)); return rvDraw(); }
  if (ds.rvrot) { RV.rot = (RV.rot + 90) % 360; return rvDraw(); }
  if (ds.rvgo) return rvLoad(RV.queue[RV.queue.indexOf(c.id) + Number(ds.rvgo)]);
  if (ds.rvchk != null) {
    const j = +ds.rvchk, on = !c.checks[j];
    const r = await run(() => api('admin.check_row', { claim_id: c.id, row: j, on })); if (!r) return;
    c.checks = r.checks;
    if (on) { const nx = c.need.find(x => !c.checks[x]); if (nx != null) Object.assign(RV, { row: nx, pic: 0, rot: 0, zoom: 1 }); }
    return rvDraw();
  }
  if (ds.pre) { if (!confirm(ds.pre === 'ok' ? '전일 숙박을 인정하고 숙박비를 지급할까요?' : '전일 숙박을 인정하지 않고 숙박비를 뺄까요?\n청구서 PDF를 다시 만들어요.')) return;
    const r = await run(() => api('admin.pre_night', { claim_id: ds.cid, decision: ds.pre }), ds.pre === 'ok' ? '전일 숙박을 인정했어요' : '전일 숙박비를 뺐어요'); if (r) { const keep = RV.row; await rvLoad(c.id); RV.row = keep; rvDraw(); } return; }
  if (ds.car) { const r = await carDecide(ds.cid, ds.car, ds.name, ds.amt, b.closest('.carcmp2')); if (r) { const keep = RV.row; await rvLoad(c.id); RV.row = keep; rvDraw(); } return; }
  if (ds.rvok) {
    b.disabled = true;
    const r = await run(() => api('admin.set_status', { claim_id: c.id, status: '확인완료' }), `${c.name} 님 확인완료`);
    b.disabled = false; if (!r) return;
    if (RV.quick) { RV.quick.done.add(c.id); RV.c = null; reload(); return qDraw(); }
    return rvNext(c.id);
  }
  if (ds.rvfix) return fixDialog(c.id, c.name, c.rows, () => (RV.quick ? (RV.quick.list = RV.quick.list.filter(x => x.id !== c.id), RV.c = null, reload(), qDraw()) : rvNext(c.id)), c.trip_name);
  if (ds.rvpdf) return savePdf(c.pdf, c.pdf_name);
  if (ds.rvedit) { const id = c.id; await editDialog(id, c.name); $('dlg').addEventListener('close', () => rvLoad(id), { once: true }); return; }
  // 빠른 확인
  const Q = RV.quick; if (!Q) return;
  const qc = id => Q.list.find(x => x.id === id);
  if (ds.qok) { const r = await run(() => api('admin.set_status', { claim_id: ds.qok, status: '확인완료', quick: true }), `${qc(ds.qok).name} 님 확인완료`); if (r) { Q.done.add(ds.qok); reload(); qDraw(); } return; }
  if (ds.qmore) { RV.queue = []; return rvLoad(ds.qmore); }
  if (ds.qfix) { const x = qc(ds.qfix); return fixDialog(x.id, x.name, x.rows, () => { Q.list = Q.list.filter(y => y.id !== x.id); reload(); qDraw(); }, x.trip_name); }
  if (ds.qall) {
    const left = Q.list.filter(x => !Q.done.has(x.id));
    if (!confirm(`남은 ${left.length}건을 확인완료로 바꿀까요?\n${left.map(x => x.name).join(', ')}`)) return;
    for (const x of left) if (await run(() => api('admin.set_status', { claim_id: x.id, status: '확인완료', quick: true }))) Q.done.add(x.id);
    toast('확인완료했어요'); reload(); return qDraw();
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && (RV.c || RV.quick) && !$('dlg').open) { if (RV.c && RV.quick) { RV.c = null; qDraw(); } else rvClose(); } });

// 대상자 엑셀: 머리줄의 사번·이름·소속 칸 (머리줄이 없으면 칸 모양으로 짐작) → 붙여넣기와 같은 방식으로 맞춤
async function readMembers(file) {
  const X = await loadLib(XLSX_URL, 'XLSX');
  const wb = X.read(await file.arrayBuffer(), { type: 'array' });
  const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }).map(r => r.map(v => String(v).trim()));
  const hi = rows.slice(0, 15).findIndex(r => r.some(v => /사번|직원번호|이름|성명/.test(v)));
  let c = null, body = rows;
  if (hi >= 0) { const h = rows[hi]; c = { no: h.findIndex(v => /사번|직원번호/.test(v)), name: h.findIndex(v => /이름|성명/.test(v)), br: h.findIndex(v => /소속|지사|부서/.test(v)) }; body = rows.slice(hi + 1); }
  return body.map(r => {
    const no = c ? (c.no >= 0 ? r[c.no] : '') : r.find(v => /^[A-Za-z]?\d{4,}$/.test(v)) || '';
    const name = c ? (c.name >= 0 ? r[c.name] : '') : r.find(v => /^[가-힣]{2,5}$/.test(v)) || '';
    const br = c && c.br >= 0 ? r[c.br] : '';
    return /^[A-Za-z]?\d{4,}$/.test(no) ? no : name ? name + (br ? `(${br})` : '') : '';
  }).filter(Boolean);
}
// 직원 명단: 엑셀 파일 → 줄 [{emp_no, name, branch}]
async function readSheet(file) {
  const X = await loadLib(XLSX_URL, 'XLSX');
  const wb = X.read(await file.arrayBuffer(), { type: 'array' });
  const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }).map(r => r.map(v => String(v).trim()));
  // 머리줄에서 사번·이름·소속 칸 찾기 (없으면 앞 세 칸)
  const hi = rows.findIndex(r => r.some(v => /사번|직원번호/.test(v)) && r.some(v => /이름|성명/.test(v)));
  let c = { no: 0, name: 1, br: 2 }, body = rows;
  if (hi >= 0) {
    const h = rows[hi];
    c = { no: h.findIndex(v => /사번|직원번호/.test(v)), name: h.findIndex(v => /이름|성명/.test(v)), br: h.findIndex(v => /소속|지사|부서/.test(v)) };
    body = rows.slice(hi + 1);
  }
  return body.filter(r => r.some(Boolean)).map(r => ({ emp_no: r[c.no] || '', name: r[c.name] || '', branch: c.br >= 0 ? r[c.br] || '' : '' }));
}
const parseText = text => String(text || '').split(/\r?\n/).filter(l => l.trim()).map(l => {
  const p = l.split(/\t|,/).map(x => x.trim()); if (p.length < 2) { const q = l.trim().split(/\s+/); return { emp_no: q[0] || '', name: q[1] || '', branch: q.slice(2).join(' ') }; }
  return { emp_no: p[0], name: p[1], branch: p[2] || '' };
});
async function previewImport() {
  const rows = S.impRows || parseText($('impText').value);
  if (!rows.length) return toast('엑셀 파일을 고르거나 명단을 붙여넣으세요.');
  const r = await run(() => api('admin.preview_employees', { rows })); if (!r) return;
  S.imp = r; S.impPayload = rows; render();
}
async function saveImport() {
  const off = $('impOff')?.checked === true;
  if (off && !confirm(`명단에 없는 ${S.imp.missing.length}명을 퇴직·제외로 바꿀까요?`)) return;
  const r = await run(() => api('admin.import_employees', { rows: S.impPayload, deactivate_missing: off })); if (!r) return;
  toast(`${r.saved}명 저장했어요${r.off ? ` · ${r.off}명 퇴직·제외` : ''}`);
  S.imp = null; S.impRows = null; S.impText = ''; S.impPayload = null; await loadEmps(); render();
}
// 은행 대량이체 양식 (Sheet1 9칸 그대로, .xls): 입금은행·계좌(숫자만)·입금액·예상예금주·입금/출금통장표시
const BULK_HEAD = ['입금은행', '입금계좌번호', '입금액', '예상예금주', '입금통장표시', '출금통장표시', '메모', 'CMS코드', '받는분 휴대폰번호'];
const BULK_GUIDE = ['[필수] 1. 입금은행에는 은행코드 및 은행명을 입력합니다.', '          예를들면 하나은행의 경우 "081" 혹은 "하나" 혹은 "하나은행"으로 입력하면 됩니다.',
  '[필수] 2. 입금계좌번호에는 구분자(-)를 제외한 숫자만 입력합니다.', '[필수] 3. 입금액에는 이체할 금액을 입력합니다.', '[선택] 4. 예상예금주는 입금계좌의 예금주를 입력합니다.',
  '          실제 예금주확인 결과와 비교하기 위한 항목입니다.', '          필요한 경우만 입력합니다.', '[선택] 5. 입금통장표시내용은 필요한 경우만 입력합니다.', '[선택] 6. 출금통장표시내용은 필요한 경우만 입력합니다.',
  '[선택] 7. 메모는 필요한 경우만 입력합니다.', '[선택] 8. CMS코드는 필요한 경우만 입력합니다.', '[선택] 9. 송금 받는 분에게 이체내용을 SMS로 통지를 원하는 경우 미리 입력 할 수 있습니다.',
  '          이체결과에서 SMS통지를 별도 실행하셔야 송금내용이 통지됩니다.', '          구분자(-)를 제외한 숫자만 입력합니다.', '* Excel Sheet의 구조는 절대로 변경하지 마십시오.',
  '* 입금은행, 입금계좌번호, 입금액은 필수입력사항입니다.', '* 입력을 마치신 후에는 "파일메뉴의 다른이름으로 저장"을 선택하신 후 파일형식을', '   Microsoft Office Excel 통합 문서 (*.xls) 또는 ',
  '   CSV(쉼표로 분리) (*.csv) 또는 ', '   텍스트(탭으로 분리) (*.txt) ', ' 를 선택하십시오.', '* 양식다운로드한 엑셀파일을 닫아주십시요.',
  '* 저장을 마치신후 파일이체등록에서 파일찾기를 하시면 됩니다.', '* 오류가 발생한건은 다운로드 후 수정하여 다시 저장하시기 바랍니다.'];
async function bulkXls(list, file) {
  list = list.filter(c => Number(c.total) > 0);
  if (!list.length) return toast('확인완료한 청구가 없어요. 확인완료한 사람만 입금 목록에 들어가요.');
  const bad = list.filter(c => !c.bank || !String(c.account || '').replace(/\D/g, ''));
  if (bad.length && !confirm(`계좌가 없는 ${bad.length}명(${bad.slice(0, 5).map(c => c.name).join(', ')})은 빼고 만들까요?`)) return;
  const ok = list.filter(c => !bad.includes(c));
  const X = await run(() => loadLib(XLSX_URL, 'XLSX')); if (!X) return;
  // 하나은행 양식과 같게(모든 칸 글자): 입금은행 · 입금계좌번호 · 입금액(청구액) · 예상예금주(이름), 나머지는 빈칸
  const aoa = [BULK_HEAD, ...ok.map(c => [normBank(c.bank), String(c.account).replace(/\D/g, ''), String(Math.round(Number(c.total))), c.name || c.holder || '', null, null, null, null, null])];
  const ws = X.utils.aoa_to_sheet(aoa); ws['!cols'] = [2616, 4124, 4124, 4124, 3697, 3925, 3925, 2901, 3925].map(w => ({ wch: Math.round(w / 256) }));
  aoa.slice(1).forEach((row, i) => row.forEach((_, c) => { const a = ws[X.utils.encode_cell({ r: i + 1, c })]; if (a) { a.t = 's'; a.z = '@'; } }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Sheet1'); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([[], ...BULK_GUIDE.map(t => ['', t])]), 'Sheet2');
  X.writeFile(wb, file.replace(/[\\/:*?"<>|]/g, '_'), { bookType: 'biff8' });
  toast(`${ok.length}명 ${won(ok.reduce((a, c) => a + Number(c.total), 0))}원 입금 목록을 만들었어요 (은행 대량이체 양식)`);
}
async function tripBulk() {
  const t = S.detail.trip;
  const { data, error } = await sb.from('claims').select('status,bank,account,holder,totals,paid_on,employees(name)').eq('trip_id', t.id).in('status', ['확인완료', '마감']);
  if (error) return toast(error.message);
  const unpaid = data.filter(c => !c.paid_on);
  if (data.length > unpaid.length && !confirm(`이미 지급한 ${data.length - unpaid.length}명은 빼고 만들어요.`)) return;
  return bulkXls(unpaid.map(c => ({ bank: c.bank, account: c.account, holder: c.holder, name: c.employees?.name, total: c.totals?.total, purpose: t.purpose })), `${t.name}_입금목록.xls`);
}
// PDF 모두 받기
async function downloadZip() {
  const t = S.detail.trip;
  toast('PDF를 모으는 중…');
  const [r, Z] = await Promise.all([run(() => api('admin.pdf_links', { trip_id: t.id })), run(() => loadLib(ZIP_URL, 'JSZip'))]);
  if (!r || !Z) return;
  const zip = new Z(); let n = 0;
  for (const f of r.files) {
    const res = await fetch(f.url).catch(() => null);
    if (res?.ok) { zip.file(f.name, await res.blob()); n++; }
  }
  saveBlob(await zip.generateAsync({ type: 'blob' }), `${t.name}_청구서.zip`.replace(/[\\/:*?"<>|]/g, '_'));
  toast(`PDF ${n}개를 받았어요`);
}

// ══ 지부 활동비: 지부장·대의원이 낸 청구를 검토·보완요청·지급 (출장 청구와 따로: admin.act_*) ══
const ACT_F = [['전체', '전체'], ['제출', '확인 대기'], ['보완요청', '보완요청'], ['확인완료', '확인완료'], ['지급', '지급완료']];
const AD = { c: null, busy: false, seq: 0 };   // 검토 창 (busy: 처리 요청 중)
Object.assign(S, { actYear: Number(today().slice(0, 4)), actF: '전체', act: null, actErr: '', actSel: new Set(), actOn: '' });
const actKind = c => (c.paid_on ? '지급' : c.status);
const actPayable = c => c.status === '확인완료' && !c.paid_on;
const actShown = () => (S.act || []).filter(c => S.actF === '전체' || actKind(c) === S.actF);
const actPicked = () => actShown().filter(c => actPayable(c) && S.actSel.has(c.id));
const actDay = at => (at ? md(new Date(new Date(at).getTime() + 9 * 3600e3).toISOString().slice(0, 10)) : '-');   // 한국 날짜
// 고른 연도가 아닌 활동일(지급 전이라 함께 보이는 청구)은 연도를 붙임
const actDate = c => (c.act_date.startsWith(String(S.actYear)) ? '' : `${c.act_date.slice(0, 4)}년 `) + md(c.act_date);
const actBadge = c => (c.paid_on ? `<span class="badge b-ok">지급완료 ${md(c.paid_on)}</span>` : `<span class="badge ${STATUS[c.status] || 'b-mute'}">${c.status === '제출' ? '확인 대기' : esc(c.status)}</span>`);

async function loadAct() {
  const year = S.actYear; S.actErr = '';
  try {
    const { items } = await api('admin.act_list', { year });
    if (year !== S.actYear) return;   // 그사이 연도를 바꿈
    S.act = items;
    const ok = new Set(items.filter(actPayable).map(c => c.id));
    S.actSel = new Set([...S.actSel].filter(id => ok.has(id)));
  } catch (e) { if (year === S.actYear) { S.act = null; S.actErr = e.message; toast(e.message); } }
}
// 참석자 명단: 한 줄에 "직책 | 성명" (activity.js parseAttendees와 같은 규칙)
const actAtt = t => String(t || '').split('\n').map(l => { const i = l.indexOf('|'); return i < 0 ? null : { title: l.slice(0, i).trim(), name: l.slice(i + 1).trim() }; }).filter(r => r && r.title && r.name);
function actTab() {
  const list = actShown(), now = Number(today().slice(0, 4)), off = AD.busy ? 'disabled' : '';
  const years = Array.from({ length: 4 }, (_, i) => now - i);
  const head = `<h2>지부 활동비</h2><div class="acts"><select class="in" id="actYear" style="max-width:140px" aria-label="연도">${years.map(v => `<option value="${v}" ${v === S.actYear ? 'selected' : ''}>${v}년</option>`).join('')}</select>
    <span class="k">활동일 기준 · 지급 전 청구는 연도와 관계없이 보여요</span></div>`;
  if (!S.act) return `<section class="panel">${head}${S.actErr ? `<div class="note bad">${esc(S.actErr)}</div><div class="acts"><button type="button" class="btn line sm" id="actRetry">다시 시도</button></div>` : '<p class="k">불러오는 중…</p>'}</section>`;
  const n = f => S.act.filter(c => f === '전체' || actKind(c) === f).length;
  const pay = list.filter(actPayable), sel = actPicked(), sum = sel.reduce((a, c) => a + Number(c.amount), 0);
  return `<section class="panel">${head}
    <div class="acts" id="actChips">${ACT_F.map(([v, l]) => `<button type="button" class="chipb" data-actf="${v}" aria-pressed="${S.actF === v}">${l} ${n(v)}</button>`).join('')}</div>
    <div class="acts"><span class="k">고른 ${sel.length}건 · ${won(sum)}원</span>
      <button type="button" class="btn line sm" id="actBulk" ${sel.length && !AD.busy ? '' : 'disabled'}>고른 건 입금 목록 엑셀</button>
      <label class="k">지급일 <input class="in" type="date" id="actOn" value="${esc(S.actOn || today())}" style="width:170px"></label>
      <button type="button" class="btn sm" id="actPay" ${sel.length && !AD.busy ? '' : 'disabled'}>고른 ${sel.length}건 지급완료</button></div>
    <div class="scroll"><table id="actTable"><tr><th>${pay.length ? `<input type="checkbox" id="actAll" ${sel.length === pay.length ? 'checked' : ''} aria-label="모두 고르기">` : ''}</th><th>제출일</th><th>지부</th><th>직책</th><th>이름</th><th>활동일</th><th class="n">금액</th><th>상태</th></tr>
      ${list.map(c => `<tr class="trow" data-act="${esc(c.id)}" tabindex="0"><td class="tck">${actPayable(c) ? `<input type="checkbox" data-actsel="${esc(c.id)}" ${S.actSel.has(c.id) ? 'checked' : ''} aria-label="${esc(c.name)} 고르기">` : ''}</td>
        <td>${actDay(c.submitted_at)}</td><td>${esc(c.branch_group)}<br><span class="k">${esc(c.branch)}</span></td><td>${esc(c.role)}</td><td><b>${esc(c.name)}</b></td><td>${actDate(c)}</td><td class="n">${won(c.amount)}원</td>
        <td>${actBadge(c)}${c.paid_on ? ` <button type="button" class="lk2 bad" data-actunpay="${esc(c.id)}" ${off}>지급 취소</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="k">청구가 없어요.</td></tr>'}
    </table></div></section>`;
}

// ── 검토 창 (출장 검토 창과 같은 모양) ──
const actRoot = () => $('actRoot') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'actRoot', onclick: actDialogClick }));
function actDialogHtml() {
  const c = AD.c, off = AD.busy ? 'disabled' : '';
  const field = (k, v) => `<tr><th>${k}</th><td style="overflow-wrap:anywhere">${v}</td></tr>`;
  const photos = (kind, title) => {
    const list = c.files.filter(f => f.kind === kind);
    return `<h3>${title} <span class="k">· ${list.length}장</span></h3>${list.length ? `<div class="ethumbs">${list.map(f => `<a class="et" href="${esc(f.url)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none;min-width:0;overflow-wrap:anywhere"><img src="${esc(f.url)}" alt="${esc(f.name)}"><span>${esc(f.name)}</span></a>`).join('')}</div>` : '<p class="k" style="margin:0">올린 사진이 없어요.</p>'}`;
  };
  const btn = (act, label, cls = 'line', style = '') => `<button type="button" class="btn ${cls} sm" data-ad="${act}" ${off} style="${style}">${label}</button>`;
  return `<div class="rvdim" data-ad="close"></div><aside class="drawer" role="dialog" aria-label="지부 활동비 검토">
    <div class="dh"><h2>${esc(c.name)} <span class="k">${esc(c.emp_no)}</span></h2><span class="meta">${esc(c.branch)} · ${esc(c.role)} · <b>${won(c.amount)}원</b></span>${actBadge(c)}
      <span class="nav"><button type="button" class="btn ghost sm" data-ad="close" aria-label="닫기">✕</button></span></div>
    <div class="dbody">
      <div class="rcard">
        <table>${field('소속', esc(c.branch))}${field('지부', esc(c.branch_group))}${field('직책', esc(c.role))}${field('성명', esc(c.name))}
          ${field('활동 일자', actDate(c))}${field('장소', esc(c.place))}${field('참석 인원 (조합원만)', `${won(c.people)}명`)}${field('사용 금액', `${won(c.amount)}원`)}
          ${field('계좌', `${esc(normBank(c.bank))} ${esc(c.account)} · ${esc(c.holder)}${c.holder !== c.name ? ' <b class="bad">(예금주 다름)</b>' : ''}`)}</table>
        <h3>지부활동 내용</h3><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(c.content)}</div>
        ${actAtt(c.typed).length ? `<h3>참석자 명단 (${actAtt(c.typed).length}명)</h3><table><tr><th>직책</th><th>성명</th></tr>${actAtt(c.typed).map(r => `<tr><td>${esc(r.title)}</td><td>${esc(r.name)}</td></tr>`).join('')}</table>`
          : c.typed ? `<h3>타이핑 기록</h3><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(c.typed)}</div>` : ''}
        ${c.fix_memo ? `<div class="note bad">보완요청: ${esc(c.fix_memo)}</div>` : ''}
        <details class="k"><summary>처리 기록</summary>${(c.history || []).map(h => `${new Date(h.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ${esc(h.what)}`).join('<br>')}</details>
      </div>
      <div class="rcard">${photos('proof', '활동 증빙')}${photos('receipt', '영수증')}</div>
    </div>
    <div class="dfoot">
      ${c.paid_on ? btn('unpay', '지급 취소', 'line', 'color:var(--bad)') : btn('del', '청구 삭제', 'line', 'color:var(--bad)')}
      ${!c.paid_on && c.status !== '보완요청' ? btn('fix', '보완요청') : ''}
      ${actPayable(c) ? btn('unok', '확인 취소') : ''}
      ${c.pdf ? '<button type="button" class="btn line sm" data-ad="pdf">PDF 받기</button>' : ''}
      <span class="grow">${c.paid_on ? '지급한 청구는 지급 취소를 먼저 해야 고칠 수 있어요.' : c.status === '보완요청' ? '보완요청 보냄 · 직원이 고쳐서 다시 내면 확인 대기로 돌아와요' : ''}</span>
      ${!c.paid_on && c.status === '제출' ? btn('ok', '확인완료', '') : ''}
    </div></aside>`;
}
function actDraw() { actRoot().innerHTML = AD.c ? actDialogHtml() : ''; document.body.style.overflow = AD.c ? 'hidden' : ''; }
async function actDialog(id) {
  const seq = ++AD.seq;
  const c = await run(() => api('admin.act_view', { id }));
  if (!c || seq !== AD.seq || S.tab !== 'act') return;
  AD.c = c; actDraw();
}
function actClose() { AD.seq++; AD.c = null; actDraw(); }
// 처리 요청 하나: 끝날 때까지 버튼을 잠그고 목록을 새로 읽음.
// 창이 처리한 청구(ids)를 보여 주고 있을 때만: 성공하면 닫고, 실패하면 그 청구를 다시 읽음
async function actDo(ids, fn, okMsg) {
  if (AD.busy) return false;
  AD.busy = true; actDraw(); render();
  const ok = await run(async () => { await fn(); return true; }, okMsg);
  const shown = AD.c?.id;
  if (ids.includes(shown)) {
    if (ok) actClose();
    else {
      const c = await api('admin.act_view', { id: shown }).catch(() => null);
      if (AD.c?.id === shown) { if (c) AD.c = c; else actClose(); }   // 못 읽으면(지워짐 등) 닫음
    }
  }
  await loadAct();
  AD.busy = false; actDraw(); render();
  return !!ok;
}
// 서버가 한 번에 500건까지 받음
const actSetPaid = async (ids, paid_on) => { for (let i = 0; i < ids.length; i += 500) await api('admin.act_paid', { ids: ids.slice(i, i + 500), paid_on }); };
const actUnpay = id => confirm('이 청구의 지급 기록을 지울까요?') && actDo([id], () => actSetPaid([id], null), '지급을 취소했어요');
const actStatus = (id, status, okMsg, memo) => actDo([id], () => api('admin.act_status', { id, status, memo }), okMsg);
async function actDialogClick(e) {
  const b = e.target.closest('[data-ad]'); if (!b || !AD.c) return;
  const c = AD.c, a = b.dataset.ad;
  if (a === 'close') return actClose();
  if (a === 'pdf') return savePdf(c.pdf, c.pdf_name);
  if (AD.busy) return;
  if (a === 'ok') return actStatus(c.id, '확인완료', `${c.name} 님 확인완료`);
  if (a === 'unok') return actStatus(c.id, '제출', '확인 대기로 되돌렸어요');
  if (a === 'fix') return actFixDialog(c);
  if (a === 'unpay') return actUnpay(c.id);
  if (a === 'del' && confirm(`${c.name} 님의 ${actDate(c)} 활동비 청구를 지울까요?\n올린 사진과 PDF도 함께 지워지고 되돌릴 수 없어요.`))
    return actDo([c.id], () => api('admin.act_delete', { id: c.id }), '청구를 지웠어요');
}
const ACT_REASONS = ['영수증 사진이 흐려요', '영수증이 없어요', '활동 증빙이 부족해요', '금액이 영수증과 달라요'];
function actFixDialog(c) {
  const dlg = $('dlg'), why = new Set();
  let typed = false;
  dlg.innerHTML = `<h3>${esc(c.name)} 님에게 보완요청</h3>
    <div class="field"><span>무엇이 문제인가요?</span><div class="chips">${ACT_REASONS.map(x => `<button type="button" data-fw="${x}" aria-pressed="false">${x}</button>`).join('')}</div></div>
    <label class="field"><span>직원에게 보낼 내용 (직원 앱에 그대로 보여요 · 직접 고쳐도 돼요)</span><textarea class="in" id="fixMemo" maxlength="300" placeholder="예: 영수증 사진을 다시 올려 주세요"></textarea></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn bad" id="fixGo">보완요청 보내기</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal();
  dlg.oninput = e => { if (e.target.id === 'fixMemo') typed = true; };
  dlg.onclose = () => { dlg.onclick = dlg.oninput = dlg.onclose = null; };
  dlg.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fw != null) {
      why.has(b.dataset.fw) ? why.delete(b.dataset.fw) : why.add(b.dataset.fw); b.setAttribute('aria-pressed', why.has(b.dataset.fw));
      if (!typed) $('fixMemo').value = why.size ? [...why].join(', ') + '. 고쳐서 다시 제출해 주세요.' : '';
      return;
    }
    if (b.id === 'dlgX') return dlg.close();
    if (b.id === 'fixGo') {
      const m = $('fixMemo').value.trim(); if (!m) return toast('내용을 적거나 사유를 눌러 주세요.');
      b.disabled = true;
      if (await actStatus(c.id, '보완요청', '보완요청을 보냈어요', m)) dlg.close(); else b.disabled = false;
    }
  };
}

$('main').addEventListener('click', e => {
  if (S.tab !== 'act' || e.target.closest('td.tck')) return;
  const el = e.target.closest('button, tr[data-act]'); if (!el) return;
  if (el.dataset.actf) { S.actF = el.dataset.actf; return render(); }
  if (el.id === 'actRetry') { render(); return loadAct().then(render); }
  if (el.dataset.actunpay) return actUnpay(el.dataset.actunpay);
  if (el.id === 'actBulk') return bulkXls(actPicked().map(c => ({ bank: c.bank, account: c.account, holder: c.holder, name: c.name, total: c.amount })), `지부활동비_입금목록_${today().replace(/-/g, '')}.xls`);
  if (el.id === 'actPay') {
    const on = $('actOn').value, ids = actPicked().map(c => c.id);
    if (!on) return toast('지급일을 넣어 주세요.');
    const sum = (S.act || []).filter(c => ids.includes(c.id)).reduce((t, c) => t + (c.amount || 0), 0);
    if (ids.length && confirm(`총 ${ids.length}건 · 합계 ${won(sum)}원\n${on} 지급완료로 처리할까요?\n(입금을 마친 뒤에 눌러 주세요)`)) return actDo(ids, () => actSetPaid(ids, on), `${ids.length}건 지급완료`);
    return;
  }
  if (el.dataset.act) return actDialog(el.dataset.act);
});
$('main').addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'actYear') { S.actYear = Number(t.value); S.act = null; S.actSel.clear(); render(); await loadAct(); return render(); }
  if (t.id === 'actOn') { S.actOn = t.value; return; }
  if (t.dataset.actsel) { t.checked ? S.actSel.add(t.dataset.actsel) : S.actSel.delete(t.dataset.actsel); return render(); }
  if (t.id === 'actAll') { actShown().filter(actPayable).forEach(c => (t.checked ? S.actSel.add(c.id) : S.actSel.delete(c.id))); return render(); }
});
$('main').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.act) e.target.click(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && AD.c && !$('dlg').open) actClose(); });

// ── 시작: 로그인 확인 ──
function loginHtml(err) {
  return `<div class="panel center"><h2>담당자 로그인</h2><p class="k">직원 앱과 같은 사번·PIN으로 들어와요.</p>
    <label class="field"><span>사번</span><input class="in" id="lEmp" inputmode="numeric" autocomplete="username"></label>
    <label class="field"><span>PIN</span><input class="in" id="lPin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></label>
    ${err ? `<div class="note bad">${esc(err)}</div>` : ''}<button type="button" class="btn" id="lGo">로그인</button>
    <a href="../app/" class="k">처음이면 직원 앱에서 [가입하기]으로 먼저 가입하세요</a></div>`;
}
async function start(err) {
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    $('main').innerHTML = loginHtml(err); $('tabs').hidden = true;
    if (start.emp) { $('lEmp').value = start.emp; if (err) $('lPin').focus(); }   // PIN이 틀려도 사번은 그대로
    const go = async () => {
      start.emp = $('lEmp').value.trim();
      try {
        const c = await api('login', { emp_no: $('lEmp').value.trim(), pin: $('lPin').value.trim() });
        const { error } = await sb.auth.signInWithPassword({ email: c.email, password: c.password });
        start(error ? error.message : '');
      } catch (e) { start(e.message); }
    };
    $('lGo').onclick = go; $('lPin').onkeydown = e => { if (e.key === 'Enter') go(); };
    return;
  }
  try {
    const r = await api('me');
    if (!r.me.is_admin) { $('main').innerHTML = `<div class="panel center"><h2>담당자만 쓰는 화면이에요</h2><a class="btn" href="../app/">직원 앱으로</a></div>`; $('tabs').hidden = true; return; }
    S.me = r.me; S.branches = r.branches; $('who').textContent = r.me.name + ' 님'; $('tabs').hidden = false;
    await Promise.all([loadEmps(), loadTrips(), loadGroups().catch(() => { S.groups = []; })]);
    render();
  } catch (e) { $('main').innerHTML = `<div class="panel center"><div class="note bad">${esc(e.message)}</div><button type="button" class="btn" onclick="location.reload()">다시 시도</button></div>`; }
}
start();

// 검토 탭 출장 줄: 마우스로 끌어서 옆으로 넘기기 (휴대폰은 손가락으로 밀기)
document.addEventListener('pointerdown', e => {
  const box = e.target.closest('#qTrips'); if (!box || e.pointerType !== 'mouse') return;
  const x0 = e.clientX, s0 = box.scrollLeft; S.qDragged = false;
  const move = ev => { const dx = ev.clientX - x0; if (Math.abs(dx) > 5) { S.qDragged = true; box.classList.add('drag'); } box.scrollLeft = s0 - dx; };
  const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); box.classList.remove('drag'); setTimeout(() => { S.qDragged = false; }, 0); };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
});
document.addEventListener('wheel', e => { const box = e.target.closest('#qTrips'); if (box && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { box.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

// 더보기 메뉴: 항목을 누르거나 바깥을 누르면 닫힘, 하나만 열림
document.addEventListener('click', e => {
  document.querySelectorAll('details.menu[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.pop button, .pop a')) d.open = false; });
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach(d => { d.open = false; }); });
