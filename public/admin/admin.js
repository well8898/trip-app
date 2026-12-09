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

const S = { tab: 'trips', me: null, branches: [], emps: [], trips: [], sel: null, detail: null, form: null, staffQ: '', staffF: '전체', tripF: '진행 중', tripQ: '', peopleF: '전체', imp: null, impText: '' };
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
    <label class="field"><span>청구 마감일 (비우면 종료일 + 14일 — 여비규정 제6조② 2주)</span><input class="in" type="date" id="f_deadline" value="${esc(f.deadline)}" style="max-width:200px"></label>
    <label class="field"><span>대상자 — 공문·메신저의 참석자 명단을 그대로 붙여넣으세요 (이름 또는 사번, 줄바꿈·쉼표 모두 돼요)</span>
      <textarea class="in" id="f_paste" placeholder="홍길동, 김영희 지부장, 20190455&#10;이민수(세종)">${esc(f.paste)}</textarea></label>
    <div id="matchBox">${matchHtml(f.match, 'form')}</div>
    ${name ? `<div class="note ok">출장명: <b>${esc(name)}</b> (같은 이름이 있으면 뒤에 번호)</div>` : ''}
    <button type="button" class="btn" id="mkTrip">출장 만들기</button>
  </section>
  ${tripsList()}</div>
  ${S.detail ? detailHtml() : ''}`;
}
function tripsList() {
  const q = S.tripQ.trim();
  const list = S.trips.filter(t => (S.tripF === '전체' || (S.tripF === '진행 중' ? !t.closed : t.closed)) && (!q || t.name.includes(q) || t.destination.includes(q)));
  return `<section class="panel" aria-label="출장 목록"><h2>출장 목록</h2>
    <div class="acts">${['진행 중', '마감', '전체'].map(x => `<button type="button" class="chipb" data-tripf="${x}" aria-pressed="${S.tripF === x}">${x}</button>`).join('')}
      <input class="in" id="tripQ" placeholder="출장명·출장지로 찾기" value="${esc(S.tripQ)}" style="flex:1;min-width:140px"></div>
    <div class="scroll"><table><tr><th>출장</th><th>기간</th><th class="n">대상</th><th>제출 현황</th></tr>
      ${list.map(t => { const c = t.counts || {}; const sub = Object.values(c).reduce((a, b) => a + b, 0);
        return `<tr class="trow ${S.sel === t.id ? 'sel' : ''}" data-trip="${t.id}" tabindex="0"><td><b>${esc(t.purpose)}</b><br><span class="k">${esc(t.destination)}${t.closed ? ' · 마감' : ' · 마감일 ' + md(t.deadline || addDays(t.end_date, 14))}</span></td>
          <td>${md(t.start_date)}${t.end_date !== t.start_date ? '~' + md(t.end_date) : ''}</td><td class="n">${t.members}</td>
          <td>${sub}/${t.members} 제출${c['보완요청'] ? ` <span class="badge b-bad">보완 ${c['보완요청']}</span>` : ''}${c['제출'] ? ` <span class="badge b-sub">확인 대기 ${c['제출']}</span>` : ''}</td></tr>`; }).join('') || `<tr><td colspan="4" class="k">${S.trips.length ? '조건에 맞는 출장이 없어요.' : '아직 출장이 없어요.'}</td></tr>`}
    </table></div>
  </section>`;
}
function detailHtml() {
  const { trip: t, people } = S.detail;
  const n = people.length, stOf = p => p.claim?.status || '미제출', st = k => people.filter(p => stOf(p) === k).length;
  const c = { 확인완료: st('확인완료') + st('마감'), 보완요청: st('보완요청'), 제출: st('제출'), 미제출: st('미제출') };
  const pc = k => n ? (c[k] / n * 100) + '%' : '0';
  const dl = t.deadline || addDays(t.end_date, 14);
  const total = people.reduce((a, p) => a + (p.claim?.totals?.total || 0), 0);
  const F = S.peopleF, shown = people.filter(p => F === '전체' || (F === '확인완료' ? ['확인완료', '마감'].includes(stOf(p)) : stOf(p) === F));
  const hist = cl => (cl.history || []).map(h => `${new Date(h.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ${esc(h.what)}${h.byName ? ' (' + esc(h.byName) + ')' : ''}`).join('<br>');
  return `<section class="panel" id="detail" aria-label="제출 현황"><h2>제출 현황 · ${esc(t.name)}</h2>
    <div class="k">${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''} · ${esc(t.destination)} · 숙박 ${esc(t.lodging)} · 식수 ${(t.trip_meals || []).map(m => (m.day ? md(m.day) + ' ' : '') + m.meals + '끼').join(', ') || '정하지 않음'} · 마감일 ${md(dl)}${t.closed ? ' · <b>마감됨</b>' : ''}</div>
    <div class="prog" aria-hidden="true"><i style="width:${pc('확인완료')};background:var(--ok)"></i><i style="width:${pc('보완요청')};background:var(--bad)"></i><i style="width:${pc('제출')};background:var(--navy)"></i></div>
    <div class="legend"><span style="--c:var(--ok)">확인완료 ${c.확인완료}</span><span style="--c:var(--bad)">보완요청 ${c.보완요청}</span><span style="--c:var(--navy)">확인 대기 ${c.제출}</span><span style="--c:var(--line)">미제출 ${c.미제출}</span><span>청구 합계 ${won(total)}원</span></div>
    <div class="acts">
      ${c.제출 ? `<button type="button" class="btn sm" id="okAll">확인 대기 ${c.제출}건 모두 확인완료</button>` : ''}
      ${c.미제출 && !t.closed ? `<button type="button" class="btn line sm" id="remind">미제출 ${c.미제출}명 알림 문구</button>` : ''}
      <button type="button" class="btn line sm" id="xlsx">입금 목록 엑셀</button>
      ${n - c.미제출 ? '<button type="button" class="btn line sm" id="zip">PDF 모두 받기</button>' : ''}
      ${t.closed ? '' : '<button type="button" class="btn line sm" id="addMem">대상자 추가</button><button type="button" class="btn line sm" id="editTrip">마감일 변경</button>'}
      ${t.closed ? '<button type="button" class="btn ghost sm" id="reopen">마감 해제</button>' : '<button type="button" class="btn ghost sm" id="close">출장 마감</button>'}
      ${people.every(p => !p.claim) ? '<button type="button" class="btn ghost sm" id="delTrip">출장 삭제</button>' : ''}
    </div>
    <div class="acts">${['전체', '미제출', '제출', '보완요청', '확인완료'].map(x => `<button type="button" class="chipb" data-pf="${x}" aria-pressed="${F === x}">${x === '제출' ? '확인 대기' : x}</button>`).join('')}</div>
    <div class="scroll"><table><tr><th>이름</th><th>소속</th><th class="n">청구액</th><th>상태</th><th>처리</th></tr>
      ${shown.map(p => { const cl = p.claim;
        return `<tr><td><b>${esc(p.name)}</b><br><span class="k">${esc(p.emp_no)}${p.activated ? '' : ' · 앱 미가입'}</span></td>
          <td>${esc(cl?.branch || p.branch || '-')}${cl && cl.branch_registered && cl.branch !== cl.branch_registered ? ' <span class="badge b-due">소속 변경</span>' : ''}</td>
          <td class="n">${cl ? won(cl.totals?.total) + '원' : '-'}</td>
          <td>${cl ? `<span class="badge ${STATUS[cl.status]}">${esc(cl.status === '제출' ? '확인 대기' : cl.status)}</span>${cl.status === '보완요청' ? `<br><span class="k">${esc(cl.fix_memo)}</span>` : ''}
            ${cl.notes ? `<br><span class="k">${esc(cl.notes).replace(/\n/g, '<br>')}</span>` : cl.meal_changes ? `<br><span class="k">식수 변경: ${esc(cl.meal_changes)}</span>` : ''}
            <details class="k"><summary>처리 기록</summary>${hist(cl)}</details>` : '<span class="badge b-mute">미제출</span>'}</td>
          <td><div class="acts">${cl ? `<button type="button" class="lk2" data-pdf="${cl.id}">PDF</button>
            ${cl.status === '제출' ? `<button type="button" class="lk2" data-ok="${cl.id}">확인완료</button>` : ''}
            ${['제출', '확인완료'].includes(cl.status) && !t.closed ? `<button type="button" class="lk2 bad" data-fix="${cl.id}" data-name="${esc(p.name)}">보완요청</button>` : ''}
            ${cl.status === '보완요청' ? `<button type="button" class="lk2" data-notify="${esc(p.emp_no)}">알림 문구</button>` : ''}
            ${['보완요청', '확인완료'].includes(cl.status) && !t.closed ? `<button type="button" class="lk2" data-undo="${cl.id}">${cl.status === '확인완료' ? '확인 취소' : '보완요청 취소'}</button>` : ''}
            ${cl.photos_archived ? '' : `<button type="button" class="lk2" data-remake="${cl.id}">PDF 다시 만들기</button>`}`
            : t.closed ? '' : `<button type="button" class="lk2 bad" data-rm="${esc(p.emp_no)}" data-name="${esc(p.name)}">대상자 제외</button>`}</div></td></tr>`; }).join('') || '<tr><td colspan="5" class="k">해당하는 사람이 없어요.</td></tr>'}
    </table></div></section>`;
}

// ══ 직원 탭 ══
const appUrl = () => new URL('../app/', location.href).href;
const empState = e => !e.active ? '퇴직·제외' : e.locked ? '잠김' : e.activated ? '가입' : e.join_code ? '코드 발급' : '미가입';
function staffTab() {
  const q = S.staffQ.trim(), F = S.staffF;
  const list = S.emps.filter(e => (F === '전체' || empState(e) === F) && (!q || e.name.includes(q) || e.emp_no.includes(q) || String(e.branch || '').includes(q)));
  const cnt = k => S.emps.filter(e => empState(e) === k).length;
  const p = S.imp;
  return `<div class="grid">
  <section class="panel"><h2>직원 명단 올리기</h2>
    <p class="k" style="margin:0">엑셀 파일을 고르거나, 엑셀에서 <b>사번 · 이름 · 소속</b> 세 칸을 복사해 붙여넣으세요. 저장 전에 바뀌는 내용을 먼저 보여 드려요.</p>
    <label class="btn line" style="text-align:center">엑셀 파일 고르기 (.xlsx · .csv)<input type="file" id="impFile" accept=".xlsx,.xls,.csv" hidden></label>
    <textarea class="in" id="impText" placeholder="20231234	홍길동	대전지사">${esc(S.impText || '')}</textarea>
    <button type="button" class="btn" id="impPrev">미리보기</button>
    ${p ? `<div class="card2">
      <b>${p.total}명 읽음</b>
      <div class="legend"><span style="--c:var(--ok)">새로 ${p.add.length}</span><span style="--c:var(--warn)">변경 ${p.change.length}</span><span style="--c:var(--navy)">다시 사용 ${p.back.length}</span><span style="--c:var(--line)">그대로 ${p.same}</span></div>
      ${p.add.length ? `<details><summary>새로 추가 ${p.add.length}명</summary><ul class="mlist">${p.add.map(r => `<li>${esc(r.emp_no)} ${esc(r.name)} <span class="r k">${esc(r.branch || r.brRaw || '소속 없음')}</span></li>`).join('')}</ul></details>` : ''}
      ${p.change.length + p.back.length ? `<details open><summary>바뀌는 사람 ${p.change.length + p.back.length}명</summary><ul class="mlist">${[...p.change, ...p.back].map(r => `<li>${esc(r.emp_no)} ${esc(r.name)} <span class="r k">${esc(r.diff)}</span></li>`).join('')}</ul></details>` : ''}
      ${p.missing.length ? `<div class="note warn">이 명단에 없는 사람 ${p.missing.length}명: ${p.missing.slice(0, 30).map(m => esc(m.name)).join(', ')}${p.missing.length > 30 ? ' 외' : ''}
        <label style="display:flex;gap:6px;margin-top:6px"><input type="checkbox" id="impOff"> 이 사람들을 퇴직·제외로 바꾸기 (전체 명단을 올릴 때만)</label></div>` : ''}
      ${p.bad.length ? `<div class="note warn">확인할 줄:<br>${p.bad.slice(0, 50).map(esc).join('<br>')}</div>` : ''}
      <button type="button" class="btn" id="impSave" ${p.total ? '' : 'disabled'}>${p.total}명 저장</button></div>` : ''}
  </section>
  <section class="panel"><h2>직원 ${S.emps.length}명</h2>
    <div class="acts">${['전체', '미가입', '코드 발급', '가입', '잠김', '퇴직·제외'].map(x => `<button type="button" class="chipb" data-sf="${x}" aria-pressed="${F === x}">${x}${x === '전체' ? '' : ' ' + cnt(x)}</button>`).join('')}</div>
    <div class="acts"><input class="in" id="staffQ" placeholder="이름·사번·소속으로 찾기" value="${esc(S.staffQ)}" style="flex:1;min-width:140px">
      ${cnt('미가입') ? `<button type="button" class="btn sm" id="codesNew">미가입 ${cnt('미가입')}명 가입 코드 만들기</button>` : ''}
      ${cnt('코드 발급') ? `<button type="button" class="btn line sm" id="codesList">발급한 코드 보기</button>` : ''}</div>
    <div class="scroll"><table><tr><th>사번</th><th>이름</th><th>소속</th><th>앱</th><th></th></tr>
      ${list.slice(0, 400).map(e => { const s = empState(e);
        return `<tr><td>${esc(e.emp_no)}</td><td>${esc(e.name)}${e.is_admin ? ' <span class="badge b-sub">담당자</span>' : ''}</td><td>${esc(e.branch || '-')}</td>
        <td><span class="badge ${{ 가입: 'b-ok', 잠김: 'b-bad', '코드 발급': 'b-sub', 미가입: 'b-mute', '퇴직·제외': 'b-mute' }[s]}">${s}</span>${s === '코드 발급' ? `<br><span class="k">${esc(e.join_code)} · ~${md(String(e.join_code_expires).slice(0, 10))}</span>` : ''}</td>
        <td>${!e.active ? '' : e.activated || e.locked ? `<button type="button" class="lk2 bad" data-reset="${esc(e.emp_no)}" data-name="${esc(e.name)}">PIN 초기화</button>`
          : `<button type="button" class="lk2" data-code="${esc(e.emp_no)}">${e.join_code ? '코드 다시 만들기' : '가입 코드 만들기'}</button>`}</td></tr>`; }).join('')}
    </table></div>${list.length > 400 ? `<p class="k">앞 400명만 보여요. 찾기로 좁혀 주세요.</p>` : ''}</section></div>`;
}

// ══ 설정 탭 ══
const mb = b => (b / 1024 / 1024).toFixed(1) + 'MB';
function settingsTab() {
  const st = S.storage;
  const pct = st ? Math.min(100, st.total / st.limit * 100) : 0;
  return `<div class="grid"><section class="panel"><h2>유류대 단가 (원/km)</h2>
    <p class="k" style="margin:0">분기마다 한 줄 넣으세요. 출장 시작일 기준으로 가장 최근 단가가 쓰여요. 단가 = 휘발유 평균가 ÷ 10km + 소모품비 90원</p>
    <table><tr><th>적용 시작일</th><th class="n">단가</th><th>메모</th></tr>${(S.fuel || []).map(r => `<tr><td>${esc(r.start_date)}</td><td class="n">${r.rate}</td><td>${esc(r.note || '')}</td></tr>`).join('')}</table>
    <div class="row3"><input class="in" type="date" id="fuelDate"><input class="in" id="fuelRate" inputmode="numeric" placeholder="단가"><input class="in" id="fuelNote" placeholder="메모"></div>
    <button type="button" class="btn" id="fuelSave">단가 저장</button></section>
    <section class="panel"><h2>앱 주소</h2><p class="k" style="margin:0">직원에게 이 주소를 보내 주세요. 휴대폰에서 열고 "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요.</p>
      <input class="in" readonly value="${esc(appUrl())}"><button type="button" class="btn line" id="copyUrl">주소 복사</button></section>
    <section class="panel"><h2>사진·PDF 보관함</h2>
      ${st ? `<div class="prog" aria-hidden="true"><i style="width:${pct}%;background:${pct > 85 ? 'var(--bad)' : pct > 65 ? 'var(--warn)' : 'var(--ok)'}"></i></div>
      <div><b>${mb(st.total)}</b> / ${mb(st.limit)} 사용 (${pct.toFixed(1)}%)</div>
      <div class="k">청구서 PDF ${mb(st.by.pdf?.bytes || 0)} (${st.by.pdf?.files || 0}개) · 사진 ${mb(st.by.photo?.bytes || 0)} (${st.by.photo?.files || 0}장) · 서명 ${mb(st.by.sign?.bytes || 0)} · 임시 ${mb(st.by.tmp?.bytes || 0)}${st.cleaned ? ` · 방금 임시 사진 ${st.cleaned}장 정리` : ''}</div>
      ${pct > 65 ? '<div class="note warn">보관함이 차고 있어요. 지난 출장을 마감하면 원본 사진이 정리돼요(사진은 PDF 안에 남아요). 오래된 PDF는 [PDF 모두 받기]로 내려받아 보관해 두세요.</div>' : ''}
      <p class="k" style="margin:0">사진은 올릴 때 자동으로 줄이고(한 장 보통 0.2~0.4MB), 제출하지 않은 임시 사진은 하루 뒤 지워요. 출장을 마감하면 원본 사진을 지우고 PDF만 남겨요.</p>` : '<div class="spin"></div>'}
    </section>
    <section class="panel"><h2>담당자 처리 기록</h2>
      <div class="scroll" style="max-height:360px;overflow:auto"><table><tr><th>때</th><th>누가</th><th>무엇을</th></tr>
        ${(S.audit || []).map(l => `<tr><td class="k">${new Date(l.at).toLocaleString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${esc(l.byName)}</td><td>${esc(l.action)}${l.detail ? `<br><span class="k">${esc(l.detail)}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="k">기록이 없어요.</td></tr>'}
      </table></div><p class="k" style="margin:0">청구별 확인·보완요청 기록은 제출 현황의 [처리 기록]에 있어요.</p></section></div>`;
}

// ══ 그리기 · 불러오기 ══
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === S.tab));
  $('main').innerHTML = S.tab === 'trips' ? tripsTab() : S.tab === 'staff' ? staffTab() : settingsTab();
}
async function loadEmps() { S.emps = (await api('admin.employees')).employees; }
async function loadTrips() { S.trips = (await api('admin.trips')).trips; }
async function loadDetail(id) { S.sel = id; S.detail = await api('admin.trip', { trip_id: id }); }
async function reload() { await Promise.all([loadTrips(), S.sel ? loadDetail(S.sel) : null]); render(); }
async function loadSettings() {
  const [{ data }, st, au] = await Promise.all([sb.from('fuel_rates').select('*').order('start_date', { ascending: false }), api('admin.storage').catch(() => null), api('admin.audit').catch(() => ({ log: [] }))]);
  S.fuel = data || []; S.storage = st; S.audit = au.log;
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
  if (S.tab === 'settings') { S.storage = null; render(); await run(loadSettings); }
  render();
};
$('logout').onclick = async () => { await sb.auth.signOut(); location.href = '../app/'; };
$('main').addEventListener('click', async e => {
  const el = e.target.closest('button, [data-trip]'); if (!el) return;
  const f = S.form, d = S.detail;
  if (el.dataset.trip) { S.peopleF = '전체'; await run(() => loadDetail(el.dataset.trip)); render(); $('detail')?.scrollIntoView({ behavior: 'smooth' }); return; }
  if (el.dataset.tripf) { S.tripF = el.dataset.tripf; return render(); }
  if (el.dataset.pf) { S.peopleF = el.dataset.pf; render(); $('detail')?.scrollIntoView(); return; }
  if (el.dataset.sf) { S.staffF = el.dataset.sf; return render(); }
  if (el.dataset.unpick) { f.match.splice(+el.dataset.i, 1); return render(); }
  if (el.id === 'mkTrip') return makeTrip();
  // 현황 처리
  if (el.dataset.pdf) { const w = window.open('', '_blank'); const r = await run(() => api('claim', { claim_id: el.dataset.pdf })); if (r?.pdf && w) w.location = r.pdf; else w?.close(); return; }
  if (el.dataset.remake) { const r = await run(() => api('admin.remake_pdf', { claim_id: el.dataset.remake }), 'PDF를 다시 만들었어요'); if (r?.pdf) window.open(r.pdf, '_blank'); return; }
  if (el.dataset.ok) { await run(() => api('admin.set_status', { claim_id: el.dataset.ok, status: '확인완료' }), '확인완료'); return reload(); }
  if (el.dataset.undo) { await run(() => api('admin.set_status', { claim_id: el.dataset.undo, status: '제출' }), '확인 대기로 되돌렸어요'); return reload(); }
  if (el.dataset.fix) return fixDialog(el.dataset.fix, el.dataset.name);
  if (el.dataset.notify) { const p = d.people.find(x => x.emp_no === el.dataset.notify); return msgDialog('보완요청 알림 문구', fixMsg(p)); }
  if (el.dataset.rm) { if (!confirm(`${el.dataset.name} 님을 이 출장 대상자에서 제외할까요?`)) return; await run(() => api('admin.remove_member', { trip_id: d.trip.id, emp_no: el.dataset.rm }), '제외했어요'); return reload(); }
  if (el.id === 'okAll') {
    const ids = d.people.filter(p => p.claim?.status === '제출').map(p => p.claim.id);
    if (!confirm(`확인 대기 ${ids.length}건을 모두 확인완료로 바꿀까요? PDF를 먼저 살펴봤는지 확인하세요.`)) return;
    for (const id of ids) await run(() => api('admin.set_status', { claim_id: id, status: '확인완료' }));
    toast(`${ids.length}건 확인완료`); return reload();
  }
  if (el.id === 'remind') return msgDialog('미제출자 알림 문구', remindMsg());
  if (el.id === 'xlsx') return downloadXlsx();
  if (el.id === 'zip') return downloadZip();
  if (el.id === 'addMem') return addMembersDialog();
  if (el.id === 'editTrip') return deadlineDialog();
  if (el.id === 'close') {
    if (!confirm('출장을 마감할까요?\n· 확인완료 건은 마감으로 바뀌고 직원은 더 고칠 수 없어요.\n· 보관함 용량을 위해 원본 사진은 지우고 청구서 PDF(사진 포함)만 남겨요.')) return;
    const r = await run(() => api('admin.close_trip', { trip_id: d.trip.id })); if (r) toast(`마감했어요${r.archived ? ` · 원본 사진 ${r.archived}장 정리` : ''}`); return reload();
  }
  if (el.id === 'reopen') { await run(() => api('admin.close_trip', { trip_id: d.trip.id, closed: false }), '마감을 해제했어요'); return reload(); }
  if (el.id === 'delTrip') { if (!confirm(`'${d.trip.name}' 출장을 삭제할까요?`)) return; if (await run(() => api('admin.delete_trip', { trip_id: d.trip.id }), '삭제했어요')) { S.sel = null; S.detail = null; } return reload(); }
  // 직원
  if (el.id === 'impPrev') return previewImport();
  if (el.id === 'impSave') return saveImport();
  if (el.id === 'codesNew') { if (!confirm('아직 가입하지 않고 코드도 없는 사람에게 가입 코드를 만들까요? (30일 유효)')) return; const r = await run(() => api('admin.issue_codes', {})); if (r) { await loadEmps(); render(); codesDialog(r.codes); } return; }
  if (el.id === 'codesList') return codesDialog(S.emps.filter(x => empState(x) === '코드 발급').map(x => ({ ...x, code: x.join_code, expires: x.join_code_expires })));
  if (el.dataset.code) { const r = await run(() => api('admin.issue_codes', { emp_nos: [el.dataset.code] })); if (r) { await loadEmps(); render(); codesDialog(r.codes); } return; }
  if (el.dataset.reset) {
    if (!confirm(`${el.dataset.name} 님의 PIN을 초기화할까요?\n잠금도 풀리고, 새 가입 코드로 다시 가입해야 해요.`)) return;
    const r = await run(() => api('admin.reset_pin', { emp_no: el.dataset.reset }));
    if (r) { await loadEmps(); render(); codesDialog([r]); } return;
  }
  // 설정
  if (el.id === 'fuelSave') { await run(() => api('admin.set_fuel', { start_date: $('fuelDate').value, rate: $('fuelRate').value, note: $('fuelNote').value }), '저장했어요'); await run(loadSettings); return render(); }
  if (el.id === 'copyUrl') return copy(appUrl(), '주소를 복사했어요');
});
$('main').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.trip) e.target.click(); });
const keepFocus = (id, fn) => { const t = $(id), pos = t.selectionStart; fn(); render(); $(id).focus(); $(id).setSelectionRange(pos, pos); };
$('main').addEventListener('input', e => {
  const t = e.target, f = S.form;
  if (t.id === 'staffQ') return keepFocus('staffQ', () => { S.staffQ = t.value; });
  if (t.id === 'tripQ') return keepFocus('tripQ', () => { S.tripQ = t.value; });
  if (t.id === 'impText') { S.impText = t.value; S.impRows = null; return; }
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
  if (t.id === 'impFile' && t.files?.[0]) {
    const rows = await run(() => readSheet(t.files[0])); if (!rows) return;
    S.impRows = rows; S.impText = rows.slice(0, 2000).map(r => [r.emp_no, r.name, r.branch].join('\t')).join('\n');
    return previewImport();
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
function addMembersDialog() {
  const dlg = $('dlg'); S.dlgMatch = [];
  dlg.innerHTML = `<h3>대상자 추가</h3><label class="field"><span>이름 또는 사번을 붙여넣으세요</span><textarea class="in" id="dlgPaste"></textarea></label><div id="dlgMatch"></div>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">추가</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal();
  $('dlgPaste').oninput = e => { S.dlgMatch = matchPaste(e.target.value); $('dlgMatch').innerHTML = matchHtml(S.dlgMatch, 'dlg'); };
  $('dlgMatch').onclick = e => { const b = e.target.closest('[data-unpick]'); if (b) { S.dlgMatch.splice(+b.dataset.i, 1); $('dlgMatch').innerHTML = matchHtml(S.dlgMatch, 'dlg'); } };
  $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = async () => {
    const ids = S.dlgMatch.filter(x => x.pick).map(x => x.pick); if (!ids.length) return toast('추가할 사람이 없어요.');
    const r = await run(() => api('admin.add_members', { trip_id: S.detail.trip.id, members: ids.join('\n') }));
    if (r) { toast(`${r.added}명 추가했어요`); dlg.close(); reload(); }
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
  return `[출장 여비 청구 안내]\n'${t.name}' 출장 여비를 아직 청구하지 않으셨어요.\n마감: ${dlText(t)}까지\n대상: ${miss.map(p => p.name).join(', ')}\n\n앱에서 청구해 주세요: ${appUrl()}\n(처음이면 담당자에게 받은 가입 코드로 가입)`;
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
function fixDialog(id, name) {
  const dlg = $('dlg');
  dlg.innerHTML = `<h3>${esc(name)} 님에게 보완요청</h3><label class="field"><span>무엇을 고쳐야 하나요? (직원 앱에 그대로 보여요)</span><textarea class="in" id="fixMemo" placeholder="예: 10/16 통행료 영수증을 올려 주세요"></textarea></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn bad" id="fixGo">보완요청 보내기</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal(); $('fixMemo').focus();
  $('dlgX').onclick = () => dlg.close();
  $('fixGo').onclick = async () => {
    const m = $('fixMemo').value.trim(); if (!m) return toast('내용을 적어 주세요.');
    if (await run(() => api('admin.set_status', { claim_id: id, status: '보완요청', memo: m }))) {
      await reload();
      const p = S.detail.people.find(x => x.claim?.id === id);
      if (p) msgDialog('보완요청을 보냈어요 — 알림 문구', fixMsg(p)); else dlg.close();
    }
  };
}
// 가입 코드 안내
function codesDialog(list) {
  const dlg = $('dlg');
  if (!list.length) return toast('만들 사람이 없어요.');
  const msg = c => `[출장 여비 앱 가입 안내]\n${c.name} 님 (사번 ${c.emp_no})\n가입 코드: ${c.code}\n${c.expires ? '기한: ' + md(String(c.expires).slice(0, 10)) + '까지\n' : ''}앱 주소: ${appUrl()}\n→ [처음 사용]을 누르고 사번·이름·가입 코드를 넣은 뒤 PIN 6자리를 만드세요.`;
  S.codes = list;
  dlg.innerHTML = `<h3>가입 코드 ${list.length}명</h3><p class="k" style="margin:0 0 8px">한 사람씩 문구를 복사해 보내거나, 엑셀로 받아 나눠 주세요. 코드는 한 번 쓰면 사라져요.</p>
    <ul class="mlist" style="max-height:320px">${list.map((c, i) => `<li><b>${esc(c.name)}</b> <span class="k">${esc(c.branch || '')} · ${esc(c.emp_no)}</span> <code style="font-size:15px;letter-spacing:2px">${esc(c.code)}</code><button type="button" class="lk2 r" data-cmsg="${i}">문구 복사</button></li>`).join('')}</ul>
    <div class="acts" style="margin-top:12px">${list.length > 1 ? '<button type="button" class="btn" id="codeXlsx">엑셀로 받기</button>' : `<button type="button" class="btn" data-cmsg="0">안내 문구 복사</button>`}<button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal();
  dlg.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'dlgX') return dlg.close();
    if (b.dataset.cmsg) return copy(msg(S.codes[+b.dataset.cmsg]), '안내 문구를 복사했어요');
    if (b.id === 'codeXlsx') {
      const X = await run(() => loadLib(XLSX_URL, 'XLSX')); if (!X) return;
      const ws = X.utils.json_to_sheet(S.codes.map(c => ({ 사번: c.emp_no, 이름: c.name, 소속: c.branch || '', 가입코드: c.code, 기한: String(c.expires || '').slice(0, 10), 앱주소: appUrl() })));
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '가입코드'); X.writeFile(wb, `가입코드_${today()}.xlsx`);
    }
  };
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
// 입금 목록 엑셀 · PDF 모두 받기
async function downloadXlsx() {
  const t = S.detail.trip;
  const { data, error } = await sb.from('claims').select('emp_no,status,branch,bank,account,holder,totals,employees(name)').eq('trip_id', t.id);
  if (error) return toast(error.message);
  const X = await run(() => loadLib(XLSX_URL, 'XLSX')); if (!X) return;
  const rows = data.sort((a, b) => String(a.branch).localeCompare(String(b.branch))).map(c => ({ 사번: c.emp_no, 성명: c.employees?.name, 소속: c.branch, 상태: c.status === '제출' ? '확인 대기' : c.status,
    은행: c.bank, 계좌번호: c.account, 예금주: c.holder, 운임: c.totals.fare, 일비: c.totals.daily, 숙박비: c.totals.lodging, 식비: c.totals.meal, 기타: c.totals.etc, 합계: c.totals.total }));
  const sum = k => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  rows.push({ 사번: '', 성명: '합계', 소속: rows.length + '명', 상태: '', 은행: '', 계좌번호: '', 예금주: '', 운임: sum('운임'), 일비: sum('일비'), 숙박비: sum('숙박비'), 식비: sum('식비'), 기타: sum('기타'), 합계: sum('합계') });
  const ws = X.utils.json_to_sheet(rows);
  ws['!cols'] = [10, 8, 12, 9, 8, 18, 8, 9, 9, 9, 9, 8, 11].map(w => ({ wch: w }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '입금목록');
  X.writeFile(wb, `${t.name}_입금목록.xlsx`.replace(/[\\/:*?"<>|]/g, '_'));
}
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

// ── 시작: 로그인 확인 ──
function loginHtml(err) {
  return `<div class="panel center"><h2>담당자 로그인</h2><p class="k">직원 앱과 같은 사번·PIN으로 들어와요.</p>
    <label class="field"><span>사번</span><input class="in" id="lEmp" inputmode="numeric" autocomplete="username"></label>
    <label class="field"><span>PIN</span><input class="in" id="lPin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></label>
    ${err ? `<div class="note bad">${esc(err)}</div>` : ''}<button type="button" class="btn" id="lGo">로그인</button>
    <a href="../app/" class="k">처음이면 직원 앱에서 가입 코드로 먼저 가입하세요</a></div>`;
}
async function start(err) {
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    $('main').innerHTML = loginHtml(err); $('tabs').hidden = true;
    const go = async () => {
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
    await Promise.all([loadEmps(), loadTrips()]);
    render();
  } catch (e) { $('main').innerHTML = `<div class="panel center"><div class="note bad">${esc(e.message)}</div><button type="button" class="btn" onclick="location.reload()">다시 시도</button></div>`; }
}
start();
