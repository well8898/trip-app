// 노동조합 여비·활동비 청구 — 직원 앱 (한 화면에 한 가지씩)
// 서버: Supabase (로그인·사진 보관·api 함수). 금액은 화면에서 미리 보여 주고, 제출하면 서버가 같은 규칙으로 다시 계산
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { RULES, INNER, INNER_HOURS, APP_CATEGORIES, TRANSPORTS, CAR, NO_FARE, RECEIPT_TRANSPORTS, ROADS, LODGING_TYPES, ABROAD, computeAbroad, computeRows, isMove, categoryCheck, lodgingTypeOf, CAR_RAIL, carReasonCheck, dayBefore , normBank } from './rules.js?v=202612301148';
import { ACT_ROLES, ACT_BUDGET_NOTE, ACT_MAX_ATTENDEES, ACT_PER_PERSON, actCap, branchGroup, activityCheck, parseAttendees } from './activity.js?v=202612301148';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=202612301148';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'trip-auth' } });
const FN = SUPABASE_URL + '/functions/v1/api';
// 사진: 영수증 글씨가 읽히는 선에서 작게 (긴 변 1100px, 보통 100~250KB) — 보관함·PDF 용량 아끼기
const PHOTO_MAX_PX = 1100, PHOTO_Q = 0.68, PHOTO_MAX_BYTES = 450 * 1024;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => (Math.round(Number(n) || 0)).toLocaleString('ko-KR') + '원';
const num = v => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
const commas = v => { const d = String(v ?? '').replace(/\D/g, ''); return d ? Number(d).toLocaleString('ko-KR') : ''; };
const WD = '일월화수목금토';
const md = d => { const [y, m, dd] = d.split('-').map(Number); return `${m}/${dd}(${WD[new Date(y, m - 1, dd).getDay()]})`; };
const days = (s, e) => { const out = []; for (let d = new Date(s + 'T00:00:00Z'); d <= new Date(e + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
const toast = m => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2000); };

const T_LABEL = { KTX: ['KTX·기차', '승차권·영수증 사진과 금액'], 버스: ['고속·시외버스', '승차권·영수증 사진과 금액'], 자차: ['자가용', '유류비 자동 계산 · 사유 선택'],
  조합차량: ['조합·법인 차량', '직접 운전하거나 함께 탄 경우 모두 · 운임 없음 · 탄 날 일비 1만원 감액'], 동승: ['개인 차량 동승', '다른 직원의 개인 차에 함께 탐 · 운임 없음'], 도보: ['도보', '운임 없음'] };
const tl = t => (T_LABEL[t] || [t])[0];
const CAR_REASONS = [
  '1. 산간오지·도서벽지 등 대중교통수단이 없어 자가용을 이용할 수밖에 없는 경우',
  '2. 출장 경로가 매우 복잡·다양하여 대중교통을 사실상 이용할 수 없는 경우',
  '3. 공무 목적상 부득이하게 심야 시간대에 이용하거나 긴급한 사유가 있는 경우',
  '4. 자가용을 이용하는 것이 운임이 더 적게 드는 경우',
  '5. 무거운 짐을 운반해야 하는 경우',
];

// ── 서버 ──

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
  const j = await res.json().catch(() => ({ error: '서버 응답을 읽지 못했어요. 인터넷 연결을 확인해 주세요.' }));
  if (!res.ok || j.error) { const e = new Error(j.error || ('서버 오류 ' + res.status)); e.status = res.status; throw e; }
  return j;
}

// 사진: 긴 변 1100px JPEG로 줄여서 내 임시 폴더(tmp/사번/)에 올림
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('사진을 읽지 못했어요. 다른 사진으로 해 보세요.');
  const enc = (px, q) => {
    const k = Math.min(1, px / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', q));
  };
  let blob = await enc(PHOTO_MAX_PX, PHOTO_Q);
  if (blob && blob.size > PHOTO_MAX_BYTES) blob = await enc(PHOTO_MAX_PX, 0.6);       // 복잡한 사진은 한 번 더 줄임
  if (blob && blob.size > PHOTO_MAX_BYTES) blob = await enc(1024, 0.6);
  return blob;
}
async function upload(file, label) {
  const blob = await shrink(file);
  const path = `tmp/${S.me.emp_no}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await sb.storage.from('claims').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('사진을 올리지 못했어요: ' + error.message);
  return { path, name: label, thumb: URL.createObjectURL(blob) };
}

// ── 상태 ──
const S = { me: null, branches: [], trips: [], view: 'boot', trip: null, f: null, cur: 0, busy: false, error: '', setup: null, done: null, routeCache: {},
  tab: 'trip', a: null, acts: undefined, actErr: '', actSeq: 0, actId: null, actClaim: null, actDone: null, uploading: 0 };
const draftKey = id => 'trip-draft:' + S.me.emp_no + ':' + id;
const saveDraft = () => { if (S.trip && S.f) try { localStorage.setItem(draftKey(S.trip.id), JSON.stringify({ ...S.f, savedAt: Date.now() })); S.savedAt = Date.now(); } catch (_) { /* 저장 못 해도 진행 */ } };
// 저장된 초안의 사진 미리보기(blob:)는 새로 열면 사라지므로 이름만 보여 줌
const loadDraft = id => {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(id)) || 'null');
    if (!d || !d.legs) return null;
    const clean = p => (p && String(p.thumb).startsWith('blob:') ? { ...p, thumb: '' } : p);
    d.legs.forEach(l => { l.receipts = (l.receipts || []).map(clean); l.proof = clean(l.proof); l.baseProof = clean(l.baseProof || null); l.baseKind ??= ''; l.baseFare ??= ''; l.baseAuto ??= false; l.baseInfo ??= ''; l.baseLoading = false; });
    d.fareReasonDetail ??= ''; d.preNight ??= { on: false, reason: '' }; if (!d.pw2) { (d.legs || []).forEach(l => { l.proofWith = null; }); d.pw2 = true; }   // 예전 초안: '한 장에 왕복' 체크는 해제 상태로 시작
    Object.values(d.days || {}).forEach(x => { x.lodgingReceipts = (x.lodgingReceipts || []).map(clean); x.lodgingType ??= ''; x.lodgingReason ??= ''; x.lodgingPlace ??= ''; });
    if (d.category === '국외' && !d.ab) d.category = '근무지외';
    if (d.ab) { Object.values(d.ab.days || {}).forEach(x => { x.receipts = (x.receipts || []).map(clean); }); (d.ab.fares || []).forEach(x => { x.receipts = (x.receipts || []).map(clean); }); }
    d.noDouble = false;
    return d;
  } catch (_) { return null; }
};
const dropDraft = id => { try { localStorage.removeItem(draftKey(id)); } catch (_) { /* 무시 */ } };

// ── 출장 → 처음 일정 (첫날 소속→출장지, 가운데 날 출장지, 마지막 날 출장지→소속) ──
function initialForm(trip) {
  if (trip.abroad) return abroadForm(trip);
  const br = S.me.branch || '', dest = trip.destination, ds = days(trip.start_date, trip.end_date);
  const leg = (date, origin, destination) => ({ date, origin, waypoint: '', destination, transport: '', road: '', km: 0, kakaoKm: null, kmEdited: false, fare: '', etc: '', receipts: [], proof: null, routeErr: '', baseKind: '', baseFare: '', baseProof: null });
  const legs = ds.length === 1 ? [leg(ds[0], br, dest), leg(ds[0], dest, br)]
    : ds.map((d, i) => i === 0 ? leg(d, br, dest) : i === ds.length - 1 ? leg(d, dest, br) : leg(d, dest, dest));
  const dayInfo = {};
  ds.forEach(d => { dayInfo[d] = { meals: null, lodging: '', lodgingReceipts: [], lodgingType: '', lodgingReason: '', lodgingPlace: '' }; });
  return { category: '근무지외', categoryEtc: '', innerHours: '', legs, days: dayInfo, fareReason: '', planOk: null, noDouble: false, preNight: { on: false, reason: '' },
    branch: br, bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name, keep: [], keptFiles: [] };
}
// ── 국외 출장 (조합 사무규칙 제13조 → 여비규정 별표3, 일반직 이하) ──
function abroadForm(trip) {
  const ab = { days: {}, fares: [] };
  days(trip.start_date, trip.end_date).forEach(d => { ab.days[d] = { prov: null, lodging: '', receipts: [] }; });
  return { category: '국외', categoryEtc: '', innerHours: '', legs: [], days: {}, ab, fareReason: '', noDouble: false,
    branch: S.me.branch || '', bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name, keep: [], keptFiles: [] };
}
const abInput = f => ({
  days: Object.entries(f.ab.days).map(([date, x]) => ({ date, provided: x.prov || 0, lodgingUsd: x.lodging })),
  fares: f.ab.fares.map(x => ({ date: x.date, desc: x.desc, krw: num(x.krw), kind: x.kind === '준비금' ? '준비금' : '교통비' })),
});
const usdTxt = n => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US');
function abDaysWhy() {
  const f = S.f, G = ABROAD.GRADES[S.trip.abroad.grade];
  for (const [d, x] of Object.entries(f.ab.days)) {
    if (x.prov == null) return md(d) + ' 제공받은 식사를 골라 주세요';
    const l = Number(String(x.lodging).replace(/[,$\s]/g, '')) || 0;
    if (l > G.lodging) return md(d) + ` 숙박비가 1박 상한 $${G.lodging}을 넘어요`;
    if (l > 0 && !x.receipts.length) return md(d) + ' 숙박 영수증을 첨부해 주세요';
  }
  return '';
}
function abDaysScreen() {
  const f = S.f, a = S.trip.abroad, G = ABROAD.GRADES[a.grade], end = S.trip.end_date;
  return `<h2>일비·식비·숙박비</h2><p class="sub">${esc([a.country, a.city].filter(Boolean).join(' '))} · ${esc(a.grade)} 등급 · 1달러 = ${Number(a.fx).toLocaleString('ko-KR')}원</p>
    <div class="note">일비 $${ABROAD.DAILY_USD}·식비 $${G.meal}는 하루 정액으로 자동 계산돼요. 숙박비는 실제 낸 금액을 달러로 넣고 영수증을 올려 주세요 (1박 상한 $${G.lodging}).</div>
    <div class="note ok"><b>제공받은 식사</b>: 기내식이나 행사에서 식사를 제공받았다면 그 끼니 수를 골라 주세요. 1끼마다 그날 식비가 3분의 1씩 줄어요.</div>
    ${Object.entries(f.ab.days).map(([d, x]) => {
      const meal = G.meal * (3 - (x.prov || 0)) / 3;
      return `<div class="card"><div class="hd"><b>${md(d)}</b><span class="k">일비 ${usdTxt(ABROAD.DAILY_USD)} · 식비 ${x.prov == null ? '-' : usdTxt(meal)}</span></div>
        <div class="field"><span>제공받은 식사</span>${ch('abprov:' + d, [['0', '없음'], ['1', '1끼'], ['2', '2끼'], ['3', '3끼']], 'four', x.prov == null ? null : String(x.prov))}</div>
        ${d === end ? '<span class="k">마지막 날은 숙박비가 없어요.</span>' : `<label class="field"><span>숙박비 (달러, 숙박하지 않았거나 법인카드로 결제했으면 비워 두세요)</span><input class="in r" data-abl="${d}" inputmode="decimal" placeholder="예: 158" value="${esc(x.lodging)}"></label>
        ${Number(String(x.lodging).replace(/[,$\s]/g, '')) > 0 ? `${thumbs(x.receipts, 'alr' + d)}${photoBtn('숙박 영수증 첨부', `data-alr="${d}"`, x.receipts.length > 0)}` : ''}`}</div>`;
    }).join('')}`;
}
function abFaresWhy() {
  const ds = days(S.trip.start_date, S.trip.end_date);
  for (const [k, x] of S.f.ab.fares.entries()) {
    const L = x.kind === '준비금' ? '준비금' : '교통비';
    if (!x.desc.trim() || !(num(x.krw) > 0)) return `${L} ${k + 1}번째: 내용과 금액을 넣어 주세요`;
    if (!ds.includes(x.date)) return `${L} ${k + 1}번째: 날짜를 골라 주세요`;
    if (!x.receipts.length) return `${L} ${k + 1}번째: 영수증을 올려 주세요`;
  }
  return '';
}
function abFaresScreen() {
  const f = S.f, ds = days(S.trip.start_date, S.trip.end_date);
  return `<h2>교통비·준비금 (실비)</h2><p class="sub">항공·철도·선박·현지 교통비와 준비금(비자·예방접종·여행자보험 등)을 원화로 넣고 영수증을 올려 주세요. (사무규칙 제13조)</p>
    <div class="note warn">공단이나 초청 기관이 낸 비용은 빼고 넣어 주세요 (여비규정 제9조②). 없으면 비워 두고 [다음]을 누르세요.</div>
    ${f.ab.fares.map((x, i) => `<div class="card"><div class="hd"><b>${x.kind === '준비금' ? '준비금' : '교통비'} ${i + 1}</b><button type="button" class="fix" data-afrm="${i}">삭제</button></div>
      <label class="field"><span>구분</span><select class="in" data-af="${i}" data-k="kind"><option ${x.kind !== '준비금' ? 'selected' : ''}>교통비</option><option ${x.kind === '준비금' ? 'selected' : ''}>준비금</option></select></label>
      <label class="field"><span>날짜</span><select class="in" data-af="${i}" data-k="date">${ds.map(d => `<option value="${d}" ${x.date === d ? 'selected' : ''}>${md(d)}</option>`).join('')}</select></label>
      <label class="field"><span>내용</span><input class="in" data-af="${i}" data-k="desc" maxlength="40" placeholder="예: 항공 인천↔나리타 (일반석)" value="${esc(x.desc)}"></label>
      <label class="field"><span>금액 (원)</span><input class="in r" data-af="${i}" data-k="krw" inputmode="numeric" placeholder="예: 428,000" value="${esc(x.krw)}"></label>
      ${thumbs(x.receipts, 'afr' + i)}${photoBtn('영수증 올리기', `data-afr="${i}"`, x.receipts.length > 0)}</div>`).join('')}
    <button type="button" class="btn line sm" id="addFare">+ 교통비·준비금 추가</button>`;
}
function abReviewWhy() {
  const p = preview(S.f);
  if (p.error) return '위 안내대로 고쳐 주세요';
  if (!S.f.noDouble) return '공단 여비를 받지 않았는지 확인해 주세요';
  return '';
}
function abReviewScreen() {
  const f = S.f, p = preview(f), a = S.trip.abroad;
  if (p.error) return `<h2>고칠 곳이 있어요</h2><div class="note bad" role="alert">${esc(p.error)}</div>`;
  const t = p.totals, photos = photoCount(f);
  return `<h2>청구 내용 확인</h2><p class="sub">${esc(S.trip.purpose)} · ${md(S.trip.start_date)} ~ ${md(S.trip.end_date)} · 국외</p>
    <div class="total"><span>청구 금액</span><strong>${won(t.total)}</strong><small>1달러 = ${Number(a.fx).toLocaleString('ko-KR')}원 · 영수증 ${photos}장</small></div>
    <label class="agree"><input type="checkbox" id="noDouble" ${f.noDouble ? 'checked' : ''}><span>이 출장의 여비를 공단에서 따로 받지 않았어요. (사무규칙 제11조⑥ 이중 지급 금지)</span></label>
    <div class="sum">
      <div class="l"><span>구분</span><b>국외 · ${esc([a.country, a.city].filter(Boolean).join(' '))} (${esc(a.grade)} 등급)</b></div>
      <div class="l"><span>일비 ${usdTxt(t.usd.daily)}</span><b>${won(t.daily)}</b><button type="button" class="fix" data-go="abDays">수정</button></div>
      <div class="l"><span>식비 ${usdTxt(t.usd.meal)}</span><b>${won(t.meal)}</b></div>
      <div class="l"><span>숙박비 ${usdTxt(t.usd.lodging)}</span><b>${won(t.lodging)}</b></div>
      <div class="l"><span>교통비 (실비)</span><b>${won(t.fare)}</b><button type="button" class="fix" data-go="abFares">수정</button></div>
      ${t.etc ? `<div class="l"><span>준비금 (실비)</span><b>${won(t.etc)}</b></div>` : ''}
    </div>
    <div class="sum">
      <div class="l"><span>입금 계좌</span><b>${esc(f.bank)} ${esc(f.account)} (${esc(f.holder)})</b><button type="button" class="fix" id="editAcct">수정</button></div>
    </div>
    <div id="acctBox" hidden class="card">
      <label class="field"><span>은행</span><input class="in" id="f_bank" value="${esc(f.bank)}"></label>
      <label class="field"><span>계좌번호</span><input class="in" id="f_account" inputmode="numeric" value="${esc(f.account)}"></label>
      <label class="field"><span>예금주 <small class="k">(본인 이름 계좌만 · 다르면 담당자가 확인해요)</small></span><input class="in" id="f_holder" value="${esc(f.holder)}"></label></div>
    <div class="savedsig">${sigSrc() ? `<img src="${esc(sigSrc())}" alt="서명">` : ''}<span>저장된 서명으로 서명해요</span></div>
    ${S.error ? `<div class="note bad" role="alert" id="err">${esc(S.error)}</div>` : ''}
    <div class="note warn">제출한 내용은 담당자가 검토한 뒤 규정에 맞게 수정할 수 있어요. 수정되면 출장 목록에서 바뀐 내용과 사유를 볼 수 있어요.</div>`;
}
function abroadFromClaim(trip, claim) {
  const f = abroadForm(trip), files = claim.claim_files || [];
  const kept = i => files.filter(x => x.kind === 'receipt' && x.row_index === i).map(x => ({ path: x.path, name: x.name, thumb: x.url, kept: true }));
  claim.rows.forEach((r, i) => {
    if (r.abroadFare) f.ab.fares.push({ date: r.date, desc: r.origin, kind: r.transport === '준비금' ? '준비금' : '교통비', krw: commas(r.fare || r.etc), receipts: kept(i) });
    else if (f.ab.days[r.date]) { const d = f.ab.days[r.date]; d.prov = r.usd?.provided ?? 0; d.lodging = r.usd?.lodging ? String(r.usd.lodging) : ''; d.receipts = kept(i); }
  });
  f.keptFiles = files.filter(x => x.kind === 'receipt' && x.row_index == null).map(x => ({ path: x.path, name: x.name, thumb: x.url, kept: true }));
  f.bank = claim.bank; f.account = claim.account; f.holder = claim.holder; f.branch = claim.branch;
  return f;
}

// 이미 낸 청구 → 고쳐서 다시 내기
function formFromClaim(trip, claim) {
  if (trip.abroad) return abroadFromClaim(trip, claim);
  const f = initialForm(trip);
  const files = claim.claim_files || [];
  f.category = claim.category === '국외' ? '근무지외' : claim.category; f.categoryEtc = claim.category_etc || ''; f.innerHours = claim.inner_hours || '';
  f.branch = claim.branch; f.bank = claim.bank; f.account = claim.account; f.holder = claim.holder; f.planOk = '그대로예요';
  f.fareReason = /^[1-5]\./.test(claim.fare_reason) || claim.fare_reason === CAR_RAIL ? claim.fare_reason : '';
  f.fareReasonDetail = claim.fare_reason_detail || '';
  const legRowsC = claim.rows.filter(r => !r.preNight), preR = claim.rows.find(r => r.preNight);
  f.legs = legRowsC.map((r, i) => {
    const pf = files.find(x => x.kind === 'route' && x.row_index === i), bf = files.find(x => x.kind === 'base' && x.row_index === i);
    return { date: r.date, origin: r.origin, waypoint: r.waypoint, destination: r.destination, transport: r.transport, km: r.km, kakaoKm: null,
      road: r.road || '', proofWith: r.proofWith ?? null, userBase: r.userBase ? commas(r.userBase) : '', kmEdited: !!r.needsProof, fare: r.transport && !NO_FARE.includes(r.transport) && r.transport !== CAR ? commas(r.fare) : '', etc: commas(r.etc),
      receipts: files.filter(x => x.kind === 'receipt' && x.row_index === i).map(x => ({ path: x.path, name: x.name, thumb: x.url, kept: true })),
      proof: pf ? { path: pf.path, name: pf.name, thumb: pf.url, kept: true } : null, routeErr: '',
      baseKind: r.baseKind || '', baseFare: r.baseFare ? commas(r.baseFare) : '', baseProof: null,
      baseAuto: !!r.baseAuto, baseInfo: r.baseInfo || '', baseKey: r.baseAuto ? [r.origin, r.destination, r.date].join('|') : null };
  });
  const seen = {};
  if (preR) { f.preNight = { on: true, reason: claim.pre_night?.reason || '' }; const d = f.days[preR.date] = emptyDay();
    d.lodging = preR.lodging ? commas(preR.lodging) : ''; d.lodgingType = preR.lodgingType || ''; d.lodgingReason = preR.lodgingReason || ''; d.lodgingPlace = preR.lodgingPlace || ''; }
  legRowsC.forEach(r => { const d = f.days[r.date]; if (!d) return;
    if (!seen[r.date]) { seen[r.date] = true; d.meals = r.meals; d.lodging = r.lodging ? commas(r.lodging) : '';
      d.lodgingType = r.lodgingType || (r.date !== trip.end_date ? 'none' : ''); d.lodgingReason = r.lodgingReason || ''; d.lodgingPlace = r.lodgingPlace || ''; } });
  f.keptFiles = files.filter(x => x.kind === 'receipt' && (x.row_index == null || !f.legs[x.row_index])).map(x => ({ path: x.path, name: x.name, thumb: x.url, kept: true }));
  f.keep = [...f.keptFiles.map(x => x.path), ...f.legs.flatMap(l => l.receipts.map(r => r.path)), ...f.legs.filter(l => l.proof).map(l => l.proof.path), ...f.legs.filter(l => l.baseProof).map(l => l.baseProof.path)];
  return f;
}

// ── 전일 숙박: 출장 첫날 바로 전날 밤, 숙박비만 (담당자가 사유를 확인한 뒤 인정) ──
const preDate = () => dayBefore(S.trip.start_date);
const preOn = f => !!f.preNight?.on && !f.ab;
const prePlace = f => (f.legs.find(l => l.date === S.trip.start_date)?.destination || S.trip.destination || '').trim();
const emptyDay = () => ({ meals: null, lodging: '', lodgingReceipts: [], lodgingType: '', lodgingReason: '', lodgingPlace: '' });
// ── 계산 (서버와 같은 rules.js) ──
const moving = l => isMove(l);
function toRows(f) {
  const rows = legRows(f);
  if (preOn(f)) {   // 구간 번호가 바뀌지 않게 맨 뒤에 붙임 (사진의 구간 번호 그대로)
    const d = f.days[preDate()] || emptyDay(), lt = d.lodgingType === 'none' ? '' : d.lodgingType || '';
    rows.push({ no: rows.length + 1, date: preDate(), origin: prePlace(f), waypoint: '', destination: prePlace(f), transport: '', preNight: true,
      km: 0, fare: 0, etc: 0, meals: 0, lodging: lt ? num(d.lodging) : 0, lodgingType: lt, lodgingReason: d.lodgingReason || '', lodgingPlace: d.lodgingPlace || '' });
  }
  return rows;
}
function legRows(f) {
  const firstOfDay = {};
  return f.legs.map((l, i) => {
    const first = !firstOfDay[l.date]; firstOfDay[l.date] = true;
    const d = f.days[l.date] || {};
    const mv = moving(l);
    return { no: i + 1, date: l.date, origin: l.origin.trim(), waypoint: l.waypoint, destination: l.destination.trim(), transport: mv ? l.transport : '', road: mv && l.transport === CAR ? l.road || '' : '', proofWith: sharedOk(l) ? l.proofWith : null,
      km: mv ? num(l.km) : 0, fare: num(l.fare), etc: num(l.etc), meals: first ? d.meals : 0, mealReason: '',
      lodging: first && d.lodgingType !== 'none' ? num(d.lodging) : 0,
      lodgingType: first && d.lodgingType !== 'none' ? d.lodgingType || '' : '', lodgingReason: first ? d.lodgingReason || '' : '', lodgingPlace: first ? d.lodgingPlace || '' : '',
      needsProof: mv && l.kmEdited,
      ...(mv && l.transport === CAR && f.fareReason === CAR_RAIL ? { userBase: num(l.userBase), baseKind: num(l.userBase) > 0 ? '직원' : '', baseFare: num(l.userBase) } : {}) };
  });
}
function preview(f) {
  if (f.ab) { try { return computeAbroad(abInput(f), S.trip, S.trip.abroad); } catch (e) { return { error: e.message }; } }
  try {
    const inner = f.category === INNER;
    return computeRows(toRows(f), S.trip, { inner, innerLong: f.innerHours === '4시간 이상', fuelRate: S.trip.fuelRate || 307, unionCar: false, carMode: f.fareReason === CAR_RAIL ? 'rail' : 'actual' });
  } catch (e) { return { error: e.message }; }
}
// 하이패스: 앞 구간 사진에 이 구간도 함께 있음
const hiLeg = l => l && moving(l) && l.transport === CAR && l.road === '고속도로';
const shareSrc = i => { for (let j = i - 1; j >= 0; j--) { const x = S.f.legs[j]; if (hiLeg(x) && x.receipts.length) return j; } return null; };
const sharedOk = l => hiLeg(l) && l.proofWith != null && hiLeg(S.f.legs[l.proofWith]) && S.f.legs[l.proofWith].receipts.length > 0 && S.f.legs.indexOf(l) > l.proofWith;
const hasCar = f => f.legs.some(l => moving(l) && l.transport === CAR);
const carReasonOk = f => f.fareReason === CAR_RAIL || (/^[1-5]\./.test(f.fareReason) && String(f.fareReasonDetail || '').trim().length >= 5);
const proofNeeded = l => moving(l) && num(l.km) > 0 && (l.kmEdited || (l.kakaoKm != null && Math.abs(l.kakaoKm - num(l.km)) > Math.max(5, l.kakaoKm * 0.1)) || (l.kakaoKm == null && l.transport === CAR));
function fareReasonOf(f) {
  if (hasCar(f)) return f.fareReason;
  const ts = f.legs.filter(moving).map(l => l.transport);
  if (ts.some(t => t === 'KTX' || t === '버스')) return '대중교통 이용';
  if (ts.includes('도보')) return '도보';
  return '해당없음';
}

// 구분 확인 (같은 시·군이면 근무지내) — 이동 구간 길찾기가 다 됐을 때만
function catWarn(f, p) {
  if (f.category === '기타' || !p || p.error) return null;
  const mv = f.legs.filter(l => moving(l) && num(l.km) > 0);
  if (!mv.length || mv.some(l => !l.places)) return null;
  return categoryCheck(f.category, mv.map(l => l.places.map(x => x.address)), p.totals.km);
}
// 숙박 지역 기본값: 그날 마지막 도착지 주소
function lodgingGuess(f, d) {
  const ls = f.legs.filter(l => l.date === d && l.places);
  const last = ls[ls.length - 1];
  return last ? lodgingTypeOf(last.places[last.places.length - 1].address) : '';
}

// ── 길찾기 ──
async function findRoute(l) {
  if (!moving(l) || !l.origin.trim() || !l.destination.trim()) { l.kakaoKm = null; return; }
  const key = [l.origin, l.waypoint, l.destination].map(s => String(s).trim()).join('|');
  try {
    const r = S.routeCache[key] || (S.routeCache[key] = await api('route', { origin: l.origin, waypoint: l.waypoint, destination: l.destination }));
    l.kakaoKm = r.km; l.path = r.path; l.places = r.places; l.routeErr = '';
    if (!l.kmEdited) l.km = r.km;
  } catch (e) { delete S.routeCache[key]; l.kakaoKm = null; l.path = null; l.routeErr = e.message; }
}
// 같은 구간 KTX·버스 요금 자동 조회 (공공데이터 TAGO) — 못 찾으면 직원이 요금·캡처 입력
async function findBase(l) {
  if (!moving(l) || l.transport !== CAR || !l.origin.trim() || !l.destination.trim()) return;
  const key = [l.origin.trim(), l.destination.trim(), l.date].join('|');
  if (l.baseKey === key) return;
  l.baseLoading = true; render();
  let r = null;
  try { r = await api('fare.base', { origin: l.origin, destination: l.destination, date: l.date }); } catch (_) { r = null; }
  l.baseLoading = false; l.baseKey = key;
  if (r && r.ok) Object.assign(l, { baseAuto: true, baseKind: r.kind, baseFare: r.kind === '없음' ? '' : commas(r.fare), baseInfo: r.info || '', baseProof: null });
  else { if (l.baseAuto) Object.assign(l, { baseKind: '', baseFare: '' }); l.baseAuto = false; l.baseInfo = ''; }
}
// 진짜 지도 (Leaflet + OpenStreetMap, 키 없음). 못 불러오면 선만 그린 그림(mapSvg)
let leafletP = null;
const loadLeaflet = () => leafletP || (leafletP = new Promise((ok, no) => {
  const sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
  sc.onload = () => (window.L ? ok(window.L) : no(new Error('leaflet'))); sc.onerror = () => { leafletP = null; no(new Error('leaflet')); };
  document.head.append(sc);
}));
async function drawMap(el, path) {
  try {
    const L = await loadLeaflet();
    if (!el.isConnected) return;
    const map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    L.polyline(path, { color: '#ffffff', weight: 8, opacity: 0.9 }).addTo(map);
    const line = L.polyline(path, { color: '#1d4ed8', weight: 5 }).addTo(map);
    L.circleMarker(path[0], { radius: 8, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).addTo(map).bindTooltip('출발');
    L.circleMarker(path[path.length - 1], { radius: 8, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }).addTo(map).bindTooltip('도착');
    map.fitBounds(line.getBounds(), { padding: [18, 18] });
    setTimeout(() => { if (el.isConnected) { map.invalidateSize(); map.fitBounds(line.getBounds(), { padding: [18, 18] }); } }, 250);
  } catch (_) { el.outerHTML = mapSvg(path); }
}
function mapSvg(path) {
  if (!path || path.length < 2) return '';
  const la = path.map(p => p[0]), lo = path.map(p => p[1]);
  const a = Math.min(...la), b = Math.max(...la), c = Math.min(...lo), d = Math.max(...lo);
  const kx = Math.cos((a + b) / 2 * Math.PI / 180), W = 320, H = 150, pad = 16;
  const sw = Math.max((d - c) * kx, 1e-6), sh = Math.max(b - a, 1e-6), sc = Math.min((W - pad * 2) / sw, (H - pad * 2) / sh);
  const ox = (W - sw * sc) / 2, oy = (H - sh * sc) / 2;
  const P = p => [(ox + (p[1] - c) * kx * sc).toFixed(1), (oy + (b - p[0]) * sc).toFixed(1)];
  const pts = path.map(P), [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
  return `<div class="map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="길찾기 경로"><polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#1d4ed8" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${sx}" cy="${sy}" r="7" fill="#16a34a"/><circle cx="${ex}" cy="${ey}" r="7" fill="#dc2626"/></svg></div>`;
}

// ── 화면 조각 ──
function brPickHtml() {   // 소속 고르기: 지역 버튼 → 그 지역 소속 버튼 (두 번 누르기)
  const st = S.setup, regions = [...new Set(S.branches.map(b => b.region))];
  const region = st.region || (S.branches.find(b => b.name === st.branch) || {}).region || '';
  return `<div class="field"><span>지역</span>${ch('region', regions.map(r => [r]), 'four', region)}</div>
    ${region ? `<div class="field"><span>소속</span>${ch('branch', S.branches.filter(b => b.region === region).map(b => [b.name]), 'two', st.branch)}</div>` : ''}`;
}
const ch = (key, items, cls = '', cur) => `<div class="choices ${cls}">${items.map(([v, label, small]) =>
  `<button type="button" class="choice ${cls ? 'c' : ''}" data-k="${esc(key)}" data-v="${esc(v)}" aria-pressed="${cur === v}"><span class="mk"></span><span>${esc(label ?? v)}${small ? `<small>${esc(small)}</small>` : ''}</span></button>`).join('')}</div>`;
const placeList = () => `<datalist id="places">${[S.trip?.destination, ...S.branches.map(b => b.name)].filter(Boolean).map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
const thumbs = (list, where) => list.length ? `<div class="thumbs">${list.map((p, i) => `<div class="thumb">${p.thumb ? `<img src="${esc(p.thumb)}" alt="${esc(p.name)}">` : esc(p.name)}<button type="button" data-del="${where}" data-i="${i}" aria-label="사진 빼기">×</button></div>`).join('')}</div>` : '';
const photoBtn = (label, attr, done, multi = true) => `<label class="photo ${done ? 'done' : ''}"><span class="pic" aria-hidden="true"></span><span class="ptx"><b>${esc(label)}${done ? ' 올림' : ''}</b>${done ? '더 올리려면 누르세요' : '찍거나 앨범에서 고르세요' + (multi ? ' (여러 장 가능)' : '')}</span><input type="file" accept="image/*" class="sr" ${multi ? 'multiple' : ''} ${attr}></label>`;
const sigSrc = () => S.me.signatureUrl || '';

// ══ 처음 설정: 소속 · 계좌 · 서명 ══
function setupScreens() {
  const st = S.setup;
  return [
    { id: 'branch', t: '내 정보', ok: () => !!st.branch,
      body: () => {
        const cur = S.branches.find(b => b.name === st.branch);
        return `<h2>소속(지역)을 선택해 주세요</h2><p class="sub">출장 첫날 출발지와 마지막 날 도착지가 돼요. 바뀌면 언제든 수정할 수 있어요.</p>
          ${brPickHtml()}
          ${cur ? `<div class="card"><span class="k">선택한 소속(지역)</span><b>${esc(cur.name)}</b><span class="k">${esc(cur.address || '')}</span></div>` : ''}`;
      } },
    { id: 'account', t: '내 정보', ok: () => st.bank.trim() && /^[\d-]{6,30}$/.test(st.account.trim()) && st.holder.trim(),
      body: () => `<h2>여비를 받을 계좌를 적어 주세요</h2><p class="sub">저장해 두고 다음부터는 확인만 해요.</p>
        <label class="field"><span>은행</span><input class="in" id="s_bank" value="${esc(st.bank)}" autocomplete="off" placeholder="예: 농협"></label>
        <label class="field"><span>계좌번호 (숫자와 - 만)</span><input class="in" id="s_account" inputmode="numeric" value="${esc(st.account)}" placeholder="예: 302-1234-5678-91"></label>
        <label class="field"><span>예금주 <small class="k">(본인 이름 계좌만 · 다르면 담당자가 확인해요)</small></span><input class="in" id="s_holder" value="${esc(st.holder)}"></label>` },
    { id: 'sign', t: '내 정보', ok: () => st.drawn || (st.keepSig && S.me.hasSignature),
      body: () => `<h2>서명을 해 주세요</h2><p class="sub">청구서 (서 명) 칸에 들어가요. 한 번 저장하면 계속 써요.</p>
        ${S.me.hasSignature && st.keepSig ? `<div class="savedsig">${sigSrc() ? `<img src="${esc(sigSrc())}" alt="저장된 서명">` : ''}<span>저장된 서명을 써요 <button type="button" class="fix" id="newSig">새로 하기</button></span></div>`
          : `<div class="sig"><canvas id="pad"></canvas><span id="padHint">여기에 손가락으로 서명해 주세요</span></div><button type="button" class="fix" id="clearSig">지우고 다시</button>`}` },
  ];
}

// ══ 청구 흐름 ══
// 화면마다 ok(): 다음으로 갈 수 있는지, why(): 못 가면 무엇이 빠졌는지 (아래 안내에 보임)
function claimScreens() {
  const f = S.f;
  if (f.ab) return [
    { id: 'abDays', t: '일비·식비·숙박', ok: () => !abDaysWhy(), why: () => abDaysWhy(), body: () => abDaysScreen() },
    { id: 'abFares', t: '교통비·준비금', ok: () => !abFaresWhy(), why: () => abFaresWhy(), body: () => abFaresScreen() },
    { id: 'review', t: '확인·제출', ok: () => !abReviewWhy(), why: () => abReviewWhy(), body: () => abReviewScreen() },
  ];
  const mv = f.legs.map((l, i) => [l, i]).filter(([l]) => moving(l));
  const list = [
    { id: 'cat', t: '구분', ok: () => APP_CATEGORIES.includes(f.category) && (f.category !== INNER || INNER_HOURS.includes(f.innerHours)) && (f.category !== '기타' || f.categoryEtc.trim()),
      why: () => f.category === INNER && !f.innerHours ? '출장 시간을 골라 주세요' : f.category === '기타' ? '기타 내용을 적어 주세요' : '구분을 골라 주세요',
      body: () => `<h2>어떤 출장이었나요?</h2><p class="sub">${esc(S.trip.name)} · ${esc(S.trip.destination)}</p>
        ${ch('category', [['근무지외', '근무지외', '다른 시·군으로 간 출장 (왕복 12km 이상)'], ['근무지내', '근무지내', '같은 시·군 안, 또는 왕복 12km 미만'], ['기타', '기타']], '', f.category)}
        <div class="note"><b>근무지내·근무지외 기준</b> (조합 사무규칙 제12조②, 여비규정 제3조②)<br>
          · <b>근무지내</b>: 같은 시·군 안에서의 출장이거나, 왕복 거리가 12km 미만인 출장. 광역시는 구가 달라도 같은 시예요.<br>
          · <b>근무지외</b>: 그 밖의 출장 (다른 시·군이고 왕복 12km 이상)<br>
          예) 대전 유성구 → 대전 서구: 근무지내 · 진주 → 사천(왕복 약 30km): 근무지외<br>
          근무지내는 출장 시간 4시간 이상 3만원, 4시간 미만 2만원이고, 왕복 2km 이내는 지급하지 않아요.</div>
        ${f.category === INNER ? `<div class="field"><span>출장 시간</span>${ch('innerHours', INNER_HOURS.map(h => [h]), 'two', f.innerHours)}</div>` : ''}
        ${f.category === '기타' ? `<label class="field"><span>기타 내용</span><input class="in" id="categoryEtc" maxlength="40" value="${esc(f.categoryEtc)}"></label>` : ''}
        <p class="hint" style="text-align:left">국외 출장은 담당자가 국외 출장으로 만든 출장에서 청구해요.</p>` },
    { id: 'plan', t: '일정', ok: () => f.legs.length > 0 && f.legs.every(l => l.origin.trim() && l.destination.trim()) && S.editLeg == null && (!preOn(f) || f.preNight.reason.trim().length >= 5),
      why: () => S.editLeg != null ? '수정 중인 구간을 [저장]해 주세요' : preOn(f) && f.preNight.reason.trim().length < 5 ? '전일 숙박 사유를 구체적으로 적어 주세요' : '모든 구간의 출발지와 도착지를 넣어 주세요',
      body: () => `<h2>일정이 맞나요?</h2><p class="sub">다른 곳을 들렀거나 다르게 다녀왔으면 그 구간을 [수정]해 주세요.</p>
        ${S.trip.rally ? '<div class="note ok"><b>집회 출장</b>: 집회 장소와 상관없이 근무지외 여비(일비·식비)로 지급해요. (사무규칙 제46조②)</div>' : ''}
        ${placeList()}<div class="legs">${f.legs.map((l, i) => legCard(l, i)).join('')}</div>
        <button type="button" class="btn line sm" id="addLeg">+ 구간 추가</button>
        <label class="field"><span>소속(지역) — 첫날 출발지</span><select class="in" id="fBranch">${S.branches.map(b => `<option ${b.name === f.branch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
        <label class="agree"><input type="checkbox" id="preNight" ${preOn(f) ? 'checked' : ''}><span><b>전일 숙박</b> — 출장 전날(${md(preDate())}) 미리 가서 숙박했어요</span></label>
        ${preOn(f) ? `<div class="note warn">담당자가 사유를 확인한 뒤 전일 숙박이 인정됩니다. 전일 숙박은 <b>숙박비만</b> 지급해요 (일비·식비 없음). 숙박비는 [식사·숙박] 단계에서 넣어요.</div>
          <label class="field"><span>전일 숙박 사유 (필수)</span><input class="in" id="preNightReason" maxlength="200" value="${esc(f.preNight.reason)}" placeholder="예: 오전 9시 행사 시작으로 당일 첫차로는 도착 불가"></label>` : ''}
        ${f.branch !== S.me.branch ? `<div class="note warn">소속을 ${esc(S.me.branch || '(없음)')}에서 ${esc(f.branch)}(으)로 바꿔요. 담당자 화면에 '소속 변경'으로 표시돼요.</div>` : ''}` },
    { id: 'trans', t: '교통', ok: () => mv.every(([l]) => TRANSPORTS.includes(l.transport)) && (!hasCar(f) || carReasonOk(f)),
      why: () => mv.some(([l]) => !TRANSPORTS.includes(l.transport)) ? '구간마다 교통편을 골라 주세요' : !f.fareReason ? '자가용을 이용한 사유를 골라 주세요' : '자가용 이용 사유를 구체적으로 적어 주세요',
      body: () => `<h2>무엇을 타고 다니셨나요?</h2><p class="sub">구간마다 골라 주세요. 첫 구간을 고르면 나머지도 같게 채워져요.</p>
        ${mv.length ? mv.map(([l, i]) => `<div class="field"><span>${md(l.date)} ${esc(l.origin)} → ${esc(l.destination)}</span>
          ${ch('trans:' + i, TRANSPORTS.map(t => [t, tl(t), T_LABEL[t][1]]), 'two', l.transport)}</div>`).join('')
          : '<div class="note ok">이동한 구간이 없어요. [다음]을 누르세요.</div>'}
        ${hasCar(f) ? `<div class="note warn"><b>자가용 운임 규칙</b> (여비규정 별표1 비고4)<br>
          · 출장 운임은 <b>철도운임이 원칙</b>이에요. 철도가 없으면 버스운임이에요.<br>
          · 자가용 이용 사유가 인정되지 않으면 <b>같은 구간 열차 요금(KTX가 다니면 KTX 일반실)이나 버스 요금</b>으로 지급해요. 자가용 실비가 더 적으면 실비로 지급해요.</div>
          <div class="field" id="carReason"><span>자가용 이용 사유 (필수)</span>
          ${ch('fareReason', [...CAR_REASONS.map(r => [r]), [CAR_RAIL, CAR_RAIL, '철도운임(철도가 없으면 버스운임)으로 청구해요 · 같은 구간 운임을 직접 넣어요']], '', f.fareReason)}</div>
          ${/^[1-5]\./.test(f.fareReason) ? `<label class="field"><span>구체적인 사유 (필수 · 담당자가 보고 판단해요)</span><input class="in" id="fareReasonDetail" maxlength="200" value="${esc(f.fareReasonDetail || '')}" placeholder="예: 근무지 또는 출장지 근처에 기차역 및 버스터미널이 없어 부득이하게 자가용을 이용함"></label>` : ''}` : ''}` },
    ...mv.flatMap(([l, i]) => l.transport === CAR
      ? (carIdx(f)[0] === i ? [{ id: 'car', t: '운임·증빙', ok: () => !carWhy(f), why: () => carWhy(f), body: () => carScreen(f) }] : [])
      : [{ id: 'leg' + i, t: '운임·증빙', ok: () => legOk(l), why: () => legWhy(l), body: () => legScreen(l, i) }]),
    { id: 'meals', t: '식사·숙박', show: () => f.category !== INNER || nights().length > 0, ok: () => !mealsWhy(), why: () => mealsWhy(),
      body: () => mealsScreen() },
    { id: 'review', t: '확인·제출', ok: () => !reviewWhy(), why: () => reviewWhy(), body: () => reviewScreen() },
  ];
  // 집회 출장: 구분은 근무지외로 고정 (사무규칙 제46조②)
  if (S.trip.rally) { f.category = '근무지외'; return list.filter(s => s.id !== 'cat' && (!s.show || s.show())); }
  return list.filter(s => !s.show || s.show());
}
function legCard(l, i) {
  const edit = S.editLeg === i;
  if (!edit) return `<div class="leg"><div class="hd"><b>${md(l.date)}</b>${moving(l) ? '' : '<span class="chip">이동 없음</span>'}<button type="button" class="fix" data-edit="${i}">수정</button></div>
    <div class="way">${!moving(l) && l.origin && l.origin === l.destination ? `${esc(l.origin)}에 머묾` : `${esc(l.origin || '(출발지)')}${l.waypoint ? ` → <span class="k">${esc(l.waypoint)}</span>` : ''} → ${esc(l.destination || '(도착지)')}`}</div></div>`;
  const ds = days(S.trip.start_date, S.trip.end_date);
  return `<div class="leg edit"><div class="hd"><b>${i + 1}번째 구간</b><button type="button" class="fix bad" data-rm="${i}">구간 삭제</button></div>
    <label class="field"><span>날짜</span><select class="in" data-lf="date" data-i="${i}">${ds.map(d => `<option value="${d}" ${d === l.date ? 'selected' : ''}>${md(d)}</option>`).join('')}</select></label>
    <label class="field"><span>출발지</span><input class="in" list="places" data-lf="origin" data-i="${i}" value="${esc(l.origin)}" placeholder="도로명 주소나 장소 이름 (예: 진주시 소호로 102)"></label>
    <label class="field"><span>경유지 (여러 곳이면 쉼표로 구분, 없으면 비워 두세요)</span><input class="in" list="places" data-lf="waypoint" data-i="${i}" value="${esc(l.waypoint)}" placeholder="도로명 주소나 장소 이름"></label>
    <label class="field"><span>도착지</span><input class="in" list="places" data-lf="destination" data-i="${i}" value="${esc(l.destination)}" placeholder="도로명 주소나 장소 이름"></label>
    <button type="button" class="btn sm" data-done="${i}">저장</button></div>`;
}
function legWhy(l) {
  if (!TRANSPORTS.includes(l.transport)) return '교통편을 골라 주세요';
  if (l.transport === CAR && !(num(l.km) > 0)) return '실제 이동거리를 넣어 주세요';
  if ((l.transport === 'KTX' || l.transport === '버스') && !(num(l.fare) > 0)) return '운임(원)을 넣어 주세요';
  if ((l.transport === 'KTX' || l.transport === '버스') && !l.receipts.length) return '이 구간 승차권이나 영수증 사진을 올려 주세요';
  if (l.transport === CAR) {
    if (!ROADS.includes(l.road)) return '증빙 방법을 골라 주세요';
    if (l.road === '고속도로' && !l.receipts.length && !sharedOk(l)) return '이 구간 하이패스 이용내역이나 통행영수증을 올려 주세요';
    if (num(l.etc) > 0 && !l.receipts.length && !sharedOk(l)) return '통행료·주차비 영수증을 올려 주세요';
    if (l.road === '국도' && !S.f.legs.some(x => moving(x) && x.transport === CAR && x.road === '국도' && x.receipts.length)) return '주유 영수증(카드전표·현금영수증)을 올려 주세요';
  }
  if (proofNeeded(l) && !l.proof) return '경로 증빙(네비·지도 캡처)을 올려 주세요';
  return '';
}
const legOk = l => !legWhy(l);
// ── 자가용: 갈 때·올 때 경로를 한 화면에, 증빙 방법은 출장 전체 한 번 ──
const carIdx = f => f.legs.map((l, i) => (moving(l) && l.transport === CAR ? i : -1)).filter(i => i >= 0);
const carTag = (f, i) => { const c = carIdx(f), k = c.indexOf(i); return c.length > 1 && k === 0 ? '갈 때' : c.length > 1 && k === c.length - 1 ? '올 때' : c.length > 1 ? (k + 1) + '번째 이동' : '이동'; };
const carRoad = f => { const c = carIdx(f).map(i => f.legs[i].road); return c.length && c.every(r => r === c[0]) ? c[0] || '' : ''; };
const carAll = f => { const c = carIdx(f); return c.length > 1 && c.slice(1).every(i => f.legs[i].proofWith === c[0]); };
function carWhy(f) {
  const c = carIdx(f), road = carRoad(f);
  for (const i of c) { const l = f.legs[i]; if (!(num(l.km) > 0)) return `${carTag(f, i)} 실제 이동거리를 넣어 주세요`; if (f.fareReason === CAR_RAIL && !(num(l.userBase) > 0)) return `${carTag(f, i)} 같은 구간 철도운임이나 버스운임을 넣어 주세요`; if (proofNeeded(l) && !l.proof) return `${carTag(f, i)} 경로 증빙(네비·지도 캡처)을 올려 주세요`; }
  if (!ROADS.includes(road)) return '증빙 방법을 골라 주세요';
  if (road === '고속도로') { const miss = c.filter(i => !f.legs[i].receipts.length && !sharedOk(f.legs[i])); if (miss.length) return miss.map(i => carTag(f, i)).join('·') + ' 하이패스 내역을 올려 주세요'; }
  if (road === '국도' && !c.some(i => f.legs[i].receipts.length)) return '주유 영수증(카드전표·현금영수증)을 올려 주세요';
  return '';
}
function carScreen(f) {
  const c = carIdx(f), road = carRoad(f), all = carAll(f), rate = S.trip.fuelRate || 307, i0 = c[0];
  const legBox = i => { const l = f.legs[i], kk = l.kakaoKm;
    return `<div class="cleg">${l.path && l.path.length > 1 ? `<div class="cmap lmap" data-lmap="${i}" role="img" aria-label="길찾기 경로 지도"></div>` : ''}<div class="cbox"><span class="ctag">${carTag(f, i)}</span><b>${md(l.date)}</b><br>${esc(l.origin)}${l.waypoint ? ` → <span class="k">${esc(l.waypoint)}</span>` : ''} → ${esc(l.destination)}<br>
      <span class="k">${l.routeErr ? '경로를 찾지 못했어요 — 실제 거리를 넣어 주세요' : kk == null ? '경로를 찾는 중…' : `카카오 추천 경로 ${kk}km`} · 유류비 ${won(Math.round(num(l.km) * rate))}</span></div></div>
      ${ch('kmok' + i, [['맞아요', '이 거리로 청구'], ['달라요', '실제 거리 입력']], 'two', l.routeErr || l.kmEdited ? '달라요' : '맞아요')}
      ${l.routeErr || l.kmEdited ? `<label class="field"><span>${carTag(f, i)} 실제 이동거리 (km)</span><input class="in r" data-lkm="${i}" inputmode="decimal" value="${esc(l.km || '')}"></label>` : ''}
      ${proofNeeded(l) ? `<div class="field"><span>${carTag(f, i)} 경로 증빙 (네비·지도 캡처)</span>${l.proof ? thumbs([l.proof], 'proof' + i) : photoBtn('경로 캡처 올리기', `data-proof="${i}"`, false, false)}</div>` : ''}
      ${f.fareReason === CAR_RAIL ? `<label class="field"><span>${carTag(f, i)} 같은 구간 철도운임 (철도가 없으면 버스운임, 편도, 원)</span><input class="in r" data-ubase="${i}" inputmode="numeric" value="${esc(l.userBase || '')}" placeholder="예: 31,200"></label>` : ''}`; };
  const slot = i => { const l = f.legs[i], sh = sharedOk(l);
    return `<div class="field"><span>${carTag(f, i)} · ${md(l.date)} ${esc(l.origin)} → ${esc(l.destination)}</span>${sh ? '<div class="note ok">앞 사진에 함께 있어요</div>' : thumbs(l.receipts, 'rc' + i) + photoBtn(carTag(f, i) + ' 하이패스 내역 올리기', `data-rc="${i}"`, l.receipts.length > 0)}</div>`; };
  const st = c.map(i => { const ok = f.legs[i].receipts.length || sharedOk(f.legs[i]); return `<span class="${ok ? 's-ok' : 's-no'}">${carTag(f, i)} ${ok ? '✓' : '영수증 필요'}</span>`; }).join('');
  return `<h2>자가용 이동</h2><p class="sub">${c.length > 1 ? '갈 때·올 때 경로를 한 번에 확인해요' : '경로를 확인해 주세요'}</p>
    ${c.map(legBox).join('')}
    <div class="field"><span>증빙은 무엇으로 낼까요? (자가용 이동 전체 한 번)</span>
      ${ch('carroad', [['고속도로', '하이패스(고속도로) 증빙', c.length > 1 ? '왕복 이용내역·통행영수증' : '이용내역·통행영수증'], ['국도', '주유(국도) 증빙', '주유소 카드전표·현금영수증']], 'two', road)}</div>
    ${road === '고속도로' ? `<div class="note warn"><b>하이패스 증빙은 ${c.length > 1 ? '왕복이 모두 있어야' : '이 구간 내역이 있어야'} 인정돼요.</b><br>${c.length > 1 ? '갈 때와 올 때 통행 내역이 각각 보여야 해요. 하이패스 앱 캡처 한 장에 모두 나오면 한 장만 올리고 아래를 체크하세요.' : '하이패스 앱 캡처나 고속도로 통행영수증을 올려 주세요.'}</div>
      ${all ? slot(i0) : c.map(slot).join('')}
      ${c.length > 1 ? `<label class="agree"><input type="checkbox" id="carAll" ${all ? 'checked' : ''} ${f.legs[i0].receipts.length ? '' : 'disabled'}><span>한 장에 ${c.length > 2 ? '모든 구간' : '갈 때·올 때'} 통행 내역이 모두 있어요${f.legs[i0].receipts.length ? '' : ' <small>(먼저 ' + carTag(f, i0) + ' 사진을 올려 주세요)</small>'}</span></label>` : ''}
      <div class="status">${st}</div>` : ''}
    ${road === '국도' ? `<div class="note">출장지나 이동 경로의 주유소에서 결제한 <b>카드전표·현금영수증 1장 이상</b>을 올려 주세요. 주유비는 따로 지급하지 않아요 (유류비는 거리 × 1km 단가로 계산).</div>
      <div class="field"><span>주유 영수증</span>${thumbs(f.legs[i0].receipts, 'rc' + i0)}${photoBtn('주유 영수증 올리기', `data-rc="${i0}"`, f.legs[i0].receipts.length > 0)}</div>
      <p class="hint" style="text-align:left">고속도로를 일부만 탔다면 하이패스 증빙을 고르고 왕복 내역을 올리거나, 주유 증빙으로 내면 돼요.</p>` : ''}
    ${road ? `<label class="field"><span>통행료·주차비 합계 (원, 없으면 비워 두세요 · 적으면 그 영수증도 함께 올려 주세요)</span><input class="in r" data-letc="${i0}" inputmode="numeric" value="${esc(f.legs[i0].etc)}"></label>` : ''}
    ${f.fareReason === CAR_RAIL ? `<div class="note info"><b>철도·버스 운임으로 청구해요.</b> 코레일·버스 예매 앱에서 같은 날 같은 구간 운임(KTX는 일반실)을 확인해 넣어 주세요. 넣은 운임과 자가용 유류비 중 <b>적은 금액</b>을 지급하고, 담당자가 운임을 확인해요.</div>`
      : `<div class="note">자가용 운임은 <b>담당자가 사유를 확인한 뒤</b> 자가용 실비 또는 같은 구간 열차·버스 요금으로 정해요. 화면의 금액은 실비 기준 예상 금액이에요.</div>`}`;
}
function legScreen(l, i) {
  const t = l.transport, ticket = t === 'KTX' || t === '버스';
  const kk = l.kakaoKm;
  const head = `<h2>${md(l.date)} ${esc(l.origin)} → ${esc(l.destination)}</h2><p class="sub">${esc(tl(t))}${l.waypoint ? ' · 경유 ' + esc(l.waypoint) : ''}</p>`;
  const route = l.routeErr ? `<div class="note bad">경로를 찾지 못했어요: ${esc(l.routeErr)}<br>출발지·도착지를 정확한 주소나 장소 이름으로 고치거나, 실제 거리를 넣고 경로 캡처를 올려 주세요.</div>`
    : kk == null ? `<div class="note">경로를 찾는 중…</div>` : (l.path && l.path.length > 1 ? `<div class="lmap" id="lmap" role="img" aria-label="길찾기 경로 지도"></div>` : '') + `<div class="card"><span class="k">카카오 길찾기 (추천 경로)</span><span><span class="km">${kk}km</span>${t === CAR ? ' · 유류비 ' + won(Math.round(num(l.km) * (S.trip.fuelRate || 307))) : ''}</span></div>`;
  const kmBox = `${ch('kmok' + i, [['맞아요', '이 거리로 청구'], ['달라요', '실제 거리 입력', '다르게 갔으면 실제 거리와 네비·지도 캡처를 받아요']], '', l.routeErr || l.kmEdited ? '달라요' : '맞아요')}
    ${l.routeErr || l.kmEdited ? `<label class="field"><span>실제 이동거리 (km)</span><input class="in r" data-lkm="${i}" inputmode="decimal" value="${esc(l.km || '')}"></label>` : ''}`;
  const proof = proofNeeded(l) ? `<div class="field"><span>경로 증빙 (네비·지도 캡처) — 청구서에 이 사진이 들어가요</span>
      ${l.proof ? thumbs([l.proof], 'proof' + i) : photoBtn('경로 캡처 올리기', `data-proof="${i}"`, false, false)}</div>` : '';
  const fuelElsewhere = t === CAR && l.road === '국도' && !l.receipts.length && S.f.legs.some(x => x !== l && moving(x) && x.transport === CAR && x.road === '국도' && x.receipts.length);
  const roadBox = t === CAR ? `<div class="field"><span>이 구간 증빙은 무엇으로 낼까요?</span>
      ${ch('road:' + i, [['고속도로', '하이패스(고속도로) 증빙', '하이패스 이용내역·통행영수증'], ['국도', '주유(국도) 증빙', '주유소 카드전표·현금영수증']], 'two', l.road)}
      <div class="note">자가용은 출장한 사실을 확인할 수 있는 증빙을 내야 해요 (여비규정 제9조의5③).<br>
      · <b>하이패스(고속도로) 증빙</b>: 이 구간의 하이패스 이용내역(앱·홈페이지 캡처)이나 고속도로 통행영수증 — 갈 때·올 때 구간마다<br>
      · <b>주유(국도) 증빙</b>: 출장지나 이동 경로의 주유소에서 결제한 카드전표·현금영수증 — 출장 전체에서 1장 이상<br>
      주유비는 따로 지급하지 않아요. 유류비는 거리 × 1km 단가로 계산돼요.</div></div>` : '';
  const rcLabel = ticket ? '이 구간 승차권·영수증 사진' : l.road === '고속도로' ? '하이패스 이용내역 또는 통행영수증 (이 구간)'
    : l.road === '국도' ? '주유 영수증 (카드전표·현금영수증)' + (fuelElsewhere ? ' — 다른 구간에 올려서 이 구간은 없어도 돼요' : '') : '영수증 사진';
  const src = t === CAR && l.road === '고속도로' && !l.receipts.length ? shareSrc(i) : null;
  const sh = sharedOk(l);
  const shareBox = src != null || sh ? `<label class="agree"><input type="checkbox" id="share${i}" ${sh ? 'checked' : ''}><span><b>앞 구간 사진에 함께 있어요</b><br>
      <small>${md(S.f.legs[sh ? l.proofWith : src].date)} ${esc(S.f.legs[sh ? l.proofWith : src].origin)} → ${esc(S.f.legs[sh ? l.proofWith : src].destination)} 구간에 올린 하이패스 사진에 이 구간도 보이면 체크하세요.</small></span></label>
      ${sh ? `<div class="note ok">사진을 다시 올리지 않아도 돼요. 담당자가 그 사진에 두 구간이 다 보이는지 확인해요.</div>` : ''}` : '';
  const receipts = RECEIPT_TRANSPORTS.includes(t) && (t !== CAR || l.road) && !sh ? `<div class="field"><span>${rcLabel}</span>
      ${thumbs(l.receipts, 'rc' + i)}${photoBtn(ticket ? '승차권, 영수증 등 사진 올리기' : '영수증 올리기', `data-rc="${i}"`, l.receipts.length > 0)}
      ${t === CAR && l.road === '고속도로' ? '<span class="k">갈 때·올 때 내역이 한 장에 같이 보이면 한 장만 올리고, 다음 구간에서 [앞 구간 사진에 함께 있어요]를 체크하세요.</span>' : ''}</div>` : '';
  const fare = ticket ? `<label class="field"><span>운임 (원)</span><input class="in r" data-lfare="${i}" inputmode="numeric" placeholder="예: 31,200" value="${esc(l.fare)}"></label>` : '';
  const etc = t === CAR && l.road ? `<label class="field"><span>통행료·주차비 (원, 없으면 비워 두세요 · 적으면 그 영수증도 올려 주세요)</span><input class="in r" data-letc="${i}" inputmode="numeric" value="${esc(l.etc)}"></label>` : '';
  const carFare = t === CAR ? Math.round(num(l.km) * (S.trip.fuelRate || 307)) : 0;
  const baseBox = t === CAR ? '<div class="note">자가용 운임은 <b>담당자가 사유를 확인한 뒤</b> 자가용 실비 또는 같은 구간 열차·버스 요금으로 정해요. 화면의 금액은 실비 기준 예상 금액이에요.</div>' : '';
  return head + route + kmBox + proof + fare + roadBox + shareBox + receipts + etc + baseBox +
    (NO_FARE.includes(t) ? `<div class="note ok">${esc(tl(t))}는 운임이 없어요. 거리는 일비 계산(왕복 300km 이상이면 날마다 일비 5천원 추가)에만 쓰여요.</div>` : '');
}
const nights = () => days(S.trip.start_date, S.trip.end_date).filter(d => d !== S.trip.end_date && S.f.legs.some(l => l.date === d));
// 숙박: 밤마다 지역 또는 '숙박 안 함'을 꼭 고름
function lodgWhy(f, d, label) {
  const x = f.days[d];
  if (!x || !x.lodgingType) return label.endsWith('전일') ? `${label} 숙박 지역을 골라 주세요` : `${label} 숙박을 골라 주세요 (안 했으면 '숙박 안 함')`;
  if (x.lodgingType === 'none') return '';
  if (!(num(x.lodging) > 0)) return `${label} 숙박비를 넣어 주세요`;
  const cap = LODGING_TYPES[x.lodgingType].cap;
  if (num(x.lodging) > Math.floor(cap * (1 + RULES.LODGING_PEAK))) return `${label} 숙박비가 상한을 초과해요`;
  if (num(x.lodging) > cap && !x.lodgingReason.trim()) return `${label} 상한 초과 사유를 입력해 주세요`;
  if (!x.lodgingReceipts.length && !f.keptFiles.length) return `${label} 숙박 영수증을 첨부해 주세요`;
  return '';
}
function mealsWhy() {
  const f = S.f;
  const legDays = new Set(f.legs.map(l => l.date));
  if (preOn(f)) { const w = lodgWhy(f, preDate(), md(preDate()) + ' 전일'); if (w) return w; if (f.days[preDate()]?.lodgingType === 'none') return '전일 숙박비가 없으면 일정에서 전일 숙박 체크를 해제해 주세요'; }
  if (f.category !== INNER) for (const [d, x] of Object.entries(f.days)) if (legDays.has(d) && x.meals == null) return md(d) + ' 식사 횟수를 선택해 주세요';
  for (const d of nights()) { const w = lodgWhy(f, d, md(d)); if (w) return w; }
  return '';
}
function lodgBox(f, d, pre) {
  const x = f.days[d];
  if (!x.lodgingType && num(x.lodging) > 0) x.lodgingType = lodgingGuess(f, d);
  const cap = LODGING_TYPES[x.lodgingType]?.cap || 0, opts = Object.entries(LODGING_TYPES).map(([k, v]) => [k, v.label, '1박 상한 ' + v.cap.toLocaleString('ko-KR') + '원']);
  if (!pre) opts.push(['none', '숙박 안 함 · 직접 결제 안 함', '조합 제공 숙소, 법인카드 결제, 숙박하지 않음']);
  return `<div class="field"><span>${pre ? '전일 숙박 — 숙박한 지역을 고르세요' : '숙박 — 숙박한 지역을 고르세요'}</span>${ch('lt:' + d, opts, 'two', x.lodgingType)}</div>
    ${x.lodgingType && x.lodgingType !== 'none' ? `<label class="field"><span>숙박비 (1박 상한 ${cap.toLocaleString('ko-KR')}원 · 부가세 포함)</span><input class="in r" data-lodg="${d}" inputmode="numeric" value="${esc(x.lodging)}" placeholder="직접 결제한 금액"></label>
      ${num(x.lodging) > cap ? `<label class="field"><span>상한 초과 사유 (성수기 등, 상한의 30%까지 · 담당자 사전 보고 필요)</span><input class="in" data-lreason="${d}" value="${esc(x.lodgingReason)}" placeholder="예: 성수기 요금"></label>` : ''}
      ${thumbs(x.lodgingReceipts, 'lr' + d)}${photoBtn('숙박 영수증 첨부', `data-lr="${d}"`, x.lodgingReceipts.length > 0)}` : ''}
    ${x.lodgingType === 'none' ? '<div class="note">숙박비 없이 넘어가요. 회사(공단) 법인카드로 결제한 숙박비는 조합에 청구하는 비용이 아니에요.</div>' : ''}`;
}
function mealsScreen() {
  const f = S.f, inner = f.category === INNER, ds = days(S.trip.start_date, S.trip.end_date), legDays = new Set(f.legs.map(l => l.date));
  const ns = new Set(nights()), pre = preOn(f);
  if (pre && !f.days[preDate()]) f.days[preDate()] = emptyDay();
  return `<h2>${inner ? '숙박비를 입력해 주세요' : ns.size || pre ? '식비와 숙박비를 입력해 주세요' : '식사 횟수를 선택해 주세요'}</h2>
    <p class="sub">${ns.size || pre ? '숙박비는 본인이 직접 결제한 경우에만 입력해 주세요.' : ''}</p>
    ${inner ? '' : `<div class="note ok"><b>식비 지급 기준</b><br>식비는 1식당 8,400원으로 지급하며, 노동조합 또는 외부에서 식사를 제공받은 경우는 제외합니다. <span class="k">(사무규칙 제11조③, 여비규정 제8조⑦)</span><br>날짜별로 제공받지 않은 식사 횟수를 선택해 주세요.</div>`}
    ${pre ? `<div class="day pre"><b>${md(preDate())} <span class="chip">전일 숙박</span></b>
      <div class="note warn">담당자가 사유를 확인한 뒤 전일 숙박이 인정됩니다. 전일 숙박은 <b>숙박비만</b> 지급해요 (일비·식비 없음).</div>
      ${lodgBox(f, preDate(), true)}</div>` : ''}
    ${ds.filter(d => legDays.has(d)).map(d => { const x = f.days[d];
      return `<div class="day"><b>${md(d)}</b>
        ${inner ? '' : `<div class="field"><span>식사 횟수 (조합 제공 식사 제외)</span><div class="choices four">${Array.from({ length: RULES.MAX_MEALS + 1 }, (_, n) => `<button type="button" class="choice c" data-mealset="${d}" data-n="${n}" aria-pressed="${x.meals === n}">${n ? n + '끼' : '없음'}</button>`).join('')}</div></div>`}
        ${ns.has(d) ? lodgBox(f, d, false) : ''}
      </div>`; }).join('')}`;
}
const photoCount = f => (f.ab ? Object.values(f.ab.days).reduce((a, d) => a + d.receipts.length, 0) + f.ab.fares.reduce((a, x) => a + x.receipts.length, 0) : 0) + f.legs.reduce((a, l) => a + l.receipts.length, 0) + Object.values(f.days).reduce((a, d) => a + d.lodgingReceipts.length, 0) + f.keptFiles.length;
const needReceipt = f => f.legs.some(l => moving(l) && RECEIPT_TRANSPORTS.includes(l.transport));
function reviewWhy() {
  const f = S.f, p = preview(f);
  if (p.error) return '위 안내대로 고쳐 주세요';
  if (catWarn(f, p)) return '구분을 고쳐 주세요';
  try { carReasonCheck(p.rows, fareReasonOf(f), f.fareReasonDetail); } catch (e) { return e.message; }
  if (needReceipt(f) && !photoCount(f)) return '운임 영수증을 1장 이상 올려 주세요';
  if (!f.noDouble) return '공단 여비를 받지 않았는지 확인해 주세요';
  return '';
}
// 자가용: 실비와 철도·버스 기준 요금
function carSummary(f, p) {
  const cars = p.rows.filter(r => r.transport === CAR && r.km > 0);
  if (!cars.length) return '';
  const car = cars.reduce((a, r) => a + r.carFare, 0);
  let err = ''; try { carReasonCheck(p.rows, fareReasonOf(f), f.fareReasonDetail); } catch (e) { err = e.message; }
  if (err) return `<div class="note bad" role="alert">${esc(err)}</div><button type="button" class="btn line sm" data-go="trans">사유 수정</button>`;
  return `<div class="note warn">자가용 운임: 실비 <b>${won(car)}</b>로 청구해요. 담당자가 사유를 인정하지 않으면 <b>같은 구간 열차·버스 요금</b>으로 바뀌어 지급돼요.</div>`;
}
function reviewScreen() {
  const f = S.f, p = preview(f);
  if (p.error) return `<h2>고칠 곳이 있어요</h2><div class="note bad" role="alert">${esc(p.error)}</div>${jumpBtn(p.error)}`;
  const t = p.totals, inner = f.category === INNER, warn = catWarn(f, p);
  const photos = photoCount(f), needRc = needReceipt(f);
  const legsN = f.legs.filter(l => l.proof).length;
  const days = new Set(p.rows.filter(r => r.daily > 0).map(r => r.date)).size;
  const meals = p.rows.reduce((a, r) => a + (r.meals || 0), 0), nights = p.rows.filter(r => r.lodging > 0).length;
  const kinds = [...new Set(p.rows.filter(r => r.transport).map(r => tl(r.transport)))].join('·');
  const line = (label, sub, amt, go) => `<div class="bl"><span class="lb">${label}${sub ? `<small>${sub}</small>` : ''}</span><b>${amt}</b>${go ? `<button type="button" class="fix" ${go}>수정</button>` : '<span class="fixsp"></span>'}</div>`;
  return `<h2>이대로 제출할까요?</h2><p class="sub">${esc(S.trip.purpose)} · ${md(S.trip.start_date)}${S.trip.end_date !== S.trip.start_date ? ' ~ ' + md(S.trip.end_date) : ''}</p>
    ${warn ? `<div class="note bad" role="alert">${esc(warn)}</div><button type="button" class="btn line sm" data-go="cat">구분 수정</button>` : ''}
    ${S.error ? `<div class="note bad" role="alert" id="err">${esc(S.error)}</div>${jumpBtn(S.error)}` : ''}
    ${needRc && !photos ? '<div class="note bad">KTX·버스·자가용 구간이 있어서 운임 영수증이 1장 이상 필요해요.</div>' : ''}
    ${carSummary(f, p)}
    ${p.tooShort ? '<div class="note warn">왕복 2km 이내 근거리 출장이라 근무지내 여비가 없어요 (여비규정 제8조⑧). 실제로 쓴 비용이 있으면 담당자에게 영수증을 내세요.</div>' : ''}
    <div class="bill">
      ${line('운임', esc(kinds || '없음'), won(t.fare), 'data-go="trans"')}
      ${line('일비', `${days}일${p.unionCar ? ' · 조합·법인 차량 이용일 1만원 감액' : ''}`, won(t.daily), '')}
      ${inner ? '' : line('식비', `${meals}끼`, won(t.meal), 'data-go="meals"')}
      ${line('숙박비', nights ? `${nights}박` : '숙박 없음', won(t.lodging), '')}
      ${t.etc ? line('기타', '통행료 등', won(t.etc), '') : ''}
      <div class="btot"><span>청구 합계</span><strong>${won(t.total)}</strong></div>
    </div>
    <div class="note info">담당자가 검토하면서 규정에 맞게 금액을 고칠 수 있어요. 고치면 출장 목록에서 바뀐 내용과 사유를 볼 수 있어요.</div>
    <div class="sum">
      <div class="l"><span>구분</span><b>${esc(f.category)}${inner ? ' · ' + esc(f.innerHours) : ''}</b><button type="button" class="fix" data-go="cat">수정</button></div>
      <div class="l"><span>이동거리</span><b>${t.km}km</b></div>
      ${fareReasonOf(f) ? `<div class="l"><span>운임 청구 사유</span><b style="font-size:13.5px">${esc(fareReasonOf(f))}</b></div>` : ''}
      <div class="l"><span>증빙 사진</span><b>영수증 ${photos}장 · 경로 ${legsN}장</b></div>
      <details class="lg"><summary><span>구간 ${p.rows.filter(r => r.transport).length}개</span><span class="k">펼쳐 보기</span></summary><div class="scroll"><table class="mini"><tr><th>일자</th><th>구간</th><th>교통</th><th class="n">km</th><th class="n">운임</th></tr>
        ${p.rows.map(r => `<tr><td>${md(r.date)}</td><td>${esc(r.origin)}${r.waypoint ? ' → ' + esc(r.waypoint) : ''} → ${esc(r.destination)}</td><td>${esc(r.transport ? tl(r.transport) : '-')}</td><td class="n">${r.km || ''}</td><td class="n">${r.fare ? r.fare.toLocaleString('ko-KR') : ''}</td></tr>`).join('')}
      </table></div></details>
    </div>
    <div class="sum">
      <div class="l"><span>근무하는 소속</span><b>${esc(f.branch)}</b><button type="button" class="fix" data-go="plan">수정</button></div>
      <div class="l"><span>입금 계좌</span><b>${esc(f.bank)} ${esc(f.account)} (${esc(f.holder)})</b><button type="button" class="fix" id="editAcct">수정</button></div>
    </div>
    <div id="acctBox" hidden class="card">
      <label class="field"><span>은행</span><input class="in" id="f_bank" value="${esc(f.bank)}"></label>
      <label class="field"><span>계좌번호</span><input class="in" id="f_account" inputmode="numeric" value="${esc(f.account)}"></label>
      <label class="field"><span>예금주 <small class="k">(본인 이름 계좌만 · 다르면 담당자가 확인해요)</small></span><input class="in" id="f_holder" value="${esc(f.holder)}"></label></div>
    <div class="savedsig">${sigSrc() ? `<img src="${esc(sigSrc())}" alt="서명">` : ''}<span>저장된 서명으로 서명해요. 제출하면 청구서 PDF가 만들어져 담당자에게 가요.</span></div>
    <label class="agree must"><input type="checkbox" id="noDouble" ${f.noDouble ? 'checked' : ''}><span><b>마지막 확인</b> 이 출장의 여비를 공단에서 따로 받지 않았어요. (사무규칙 제11조⑥ 이중 지급 금지)</span></label>`;
}
// 오류 문구에 'n번째 구간'이 있으면 그 화면으로 가는 버튼
function jumpBtn(msg) {
  const m = String(msg).match(/(\d+)번째 구간/), flow = screens();
  if (!m) return '';
  const i = +m[1] - 1, isLodg = /숙박/.test(msg);
  const id = isLodg ? 'meals' : flow.some(s => s.id === 'leg' + i) ? 'leg' + i : 'plan';
  return `<button type="button" class="btn line sm" data-go="${id}">그 화면으로 가서 고치기</button>`;
}

// ══ 홈 · 로그인 · 완료 ══
const deadlineOf = t => t.deadline || addDays(t.end_date, RULES.DEADLINE_DAYS);
// 두 탭이 같이 쓰는 아래쪽: 내 정보 · 담당자 화면 · 로그아웃 · 만든 사람
const STATUS_LABEL = { 제출: '확인 중' };   // 목록 칩과 같은 말
const homeFoot = () => `<div class="sect">내 정보</div>
    <div class="group"><button type="button" class="gl" id="editMe"><span>${esc(S.me.branch || '소속 없음')} · ${esc(normBank(S.me.bank))} ${esc((S.me.account || '').slice(0, 6))}…</span><span class="st due">수정 ›</span></button>
      ${S.me.is_admin ? '<a class="gl" href="../admin/" style="text-decoration:none"><span>담당자 화면</span><span class="st">›</span></a>' : ''}
      <button type="button" class="gl" id="logout"><span>로그아웃</span><span class="st">›</span></button></div>
    <p class="maker">한국승강기안전공단노동조합 <br>© 2026 제4대 집행부 총무국장 이재익. All rights reserved.</p>`;
function homeHtml() {
  const due = t => { const n = Math.ceil((new Date(deadlineOf(t)) - new Date(today())) / 864e5); return n < 0 ? '마감일 지남' : n === 0 ? '오늘 마감' : `마감 D-${n}`; };
  // 할 일 먼저: 보완요청 → 미제출(마감 가까운 순) → 나머지(최근 출장 순)
  const rank = t => t.claim?.status === '보완요청' && !t.closed ? 0 : !t.claim && !t.closed ? 1 : 2;
  const list = [...S.trips].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? deadlineOf(a).localeCompare(deadlineOf(b)) : String(b.start_date).localeCompare(String(a.start_date))));
  const todo = list.filter(t => rank(t) < 2).length;
  // 상태 칩 · 날짜/장소 줄 · 아래 할 일 줄
  const chip = t => { const c = t.claim;
    if (t.closed && !c) return '<span class="chip mute">마감</span>';
    if (!c) return '<span class="chip todo">미제출</span>';
    return { '제출': '<span class="chip mute">확인 중</span>', '보완요청': '<span class="chip warn">보완요청</span>', '확인완료': '<span class="chip ok">확인완료</span>', '마감': '<span class="chip mute">마감</span>' }[c.status] || ''; };
  const when = t => `${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''}`;
  const meta = t => [when(t), esc(t.destination), t.claim?.totals ? won(t.claim.totals.total) : (!t.closed ? (due(t) === '마감일 지남' ? '마감일 지남 (제출 가능)' : due(t)) : '')].filter(Boolean).join(' · ');
  const go = t => { const c = t.claim;
    if (t.closed && !c) return ['마감된 출장', 'mute'];
    if (!c) return ['청구하기', ''];
    if (c.status === '보완요청' && !t.closed) return ['고쳐서 다시 내기', ''];
    if (c.status === '제출') return ['제출 내용 보기', 'mute'];
    return ['청구서 보기', 'mute']; };
  const card = t => { const [g, gc] = go(t); return `<button type="button" class="trip trip2 ${gc}" data-trip="${t.id}">
      <span class="t1"><b>${esc(t.purpose)}</b>${chip(t)}</span>
      <span class="meta">${meta(t)}</span>
      ${t.claim?.status === '보완요청' && !t.closed ? `<span class="memo">${esc(t.claim.fix_memo || '담당자 메모를 확인해 주세요.')}</span>` : ''}
      <span class="go"><span>${g}</span><span aria-hidden="true">›</span></span></button>`; };
  const fixes = list.filter(t => rank(t) === 0), notyet = list.filter(t => rank(t) === 1);
  const checking = list.filter(t => rank(t) === 2 && t.claim?.status === '제출' && !t.closed);
  const past = list.filter(t => rank(t) === 2 && !checking.includes(t));
  const sect = (title, arr) => arr.length ? `<div class="sect">${title}</div>${arr.map(card).join('')}` : '';
  return `<div class="homehd"><h1>내 출장</h1>${todo ? `<span class="cnt">할 일 ${todo}건</span>` : ''}</div><p class="sub">${esc(S.me.name)} 님 · 새 출장 건은 담당자가 열어 드려요</p>
    ${list.length ? '' : '<div class="note">아직 대상자로 들어간 출장이 없어요. 담당자가 출장을 만들면 여기에 보여요.</div>'}
    ${sect('고쳐서 다시 내야 해요', fixes)}
    ${sect('청구해야 해요', notyet)}
    ${sect('확인 중', checking)}
    ${past.length ? `<div class="sect">지난 출장</div>${past.slice(0, S.morePast ? past.length : 5).map(card).join('')}
      ${past.length > 5 && !S.morePast ? `<button type="button" class="btn line sm" id="morePast">지난 출장 더 보기 (${past.length - 5}건)</button>` : ''}` : ''}
    ${homeFoot()}`;
}
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

function tripHtml(t, view) {
  const c = view.claim;
  return `<h2>${esc(t.purpose)}</h2><p class="sub">${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''} · ${esc(t.destination)}</p>
    <div class="sum"><div class="l"><span>상태</span><b>${esc(STATUS_LABEL[c.status] || c.status)}</b></div><div class="l"><span>청구금액</span><b>${won(c.totals.total)}</b></div>
      ${[['운임', 'fare'], ['일비', 'daily'], ['식비', 'meal'], ['숙박비', 'lodging'], ['그 밖의 비용', 'etc']].filter(([, k]) => c.totals[k]).map(([l, k]) => `<div class="l sm"><span>· ${l}</span><b>${won(c.totals[k])}</b></div>`).join('')}
      <div class="l"><span>제출 시각</span><b>${new Date(c.submitted_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}</b></div></div>
    ${c.status === '보완요청' ? `<div class="note bad"><b>보완요청</b><br>${esc(c.fix_memo)}</div>` : ''}
    ${String(c.notes || '').split('\n').filter(l => l.startsWith('담당자 수정')).map(l => `<div class="note warn">${esc(l)}</div>`).join('')}
    ${view.pdf ? `<button type="button" class="btn line" id="savePdf">청구서 PDF 받기</button>` : ''}
    ${['제출', '보완요청'].includes(c.status) && !t.closed ? '<button type="button" class="btn" id="redo">수정 후 다시 제출</button><button type="button" class="btn ghost danger" id="delClaim">이 청구 지우기</button><p class="sub" style="text-align:center;margin-top:-4px">잘못 올렸다면 지우고 처음부터 다시 청구할 수 있어요.</p>'
      : ['제출', '보완요청'].includes(c.status) ? '<div class="note warn">출장이 마감되어 앱에서 고칠 수 없어요. 담당자에게 문의해 주세요.</div>'
      : '<div class="note ok">확인이 끝났어요. 고칠 것이 있으면 담당자에게 말해 주세요.</div>'}`;
}

// ── 로그인 (숫자 키패드 PIN) ──
const PRIVACY = `<details class="card"><summary><b>개인정보 수집·이용 안내</b> (눌러서 보기)</summary>
  <p class="sub">· 수집 항목: 사번, 이름, 소속, 입금 계좌(은행·계좌번호·예금주), 서명, 출장 경로, 영수증·경로 사진<br>
  · 이용 목적: 출장 여비·지부 활동비 청구서 작성과 지급<br>
  · 보관 기간: 조합 회계 서류 보존 기간 동안 보관하고 지나면 지워요.<br>
  · 동의하지 않을 수 있지만, 그 경우 앱으로 여비를 청구할 수 없어요 (종이 청구서로 청구).</p></details>`;
const pinDots = n => `<div class="dots" aria-label="${n}자리 입력됨">${[0, 1, 2, 3, 4, 5].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>`;
const keypad = () => `<div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clr', '0', 'del'].map(k =>
  `<button type="button" class="key ${k.length > 1 ? 'fn' : ''}" data-key="${k}" aria-label="${k === 'del' ? '한 자리 지우기' : k === 'clr' ? '모두 지우기' : k}">${k === 'del' ? '⌫' : k === 'clr' ? '전체 삭제' : k}</button>`).join('')}</div>`;
function loginHtml() {
  const L = S.login;
  const err = L.err ? `<div class="note bad" role="alert">${esc(L.err)}</div>` : '';
  if (L.mode === 'first') return `<h2>처음 사용하시나요?</h2><p class="sub">사번과 이름을 확인하고 숫자 6자리 PIN을 만들어요.</p>
    <label class="field"><span>사번</span><input class="in" id="l_emp" inputmode="numeric" autocomplete="username" placeholder="사번 8자리 입력" value="${esc(L.emp)}"></label>
    <label class="field"><span>이름</span><input class="in" id="l_name" value="${esc(L.name)}"></label>
    ${PRIVACY}
    <label class="agree"><input type="checkbox" id="l_agree" ${L.agree ? 'checked' : ''}><span>개인정보 수집·이용에 동의해요 (필수)</span></label>
    ${err}
    <button type="button" class="btn" id="toPin">다음 — PIN 만들기</button>
    <button type="button" class="fix" id="toLogin" style="align-self:center">이미 가입했어요 (로그인)</button>`;
  if (L.mode === 'newpin' || L.mode === 'newpin2') return `<h2>${L.mode === 'newpin' ? '새 PIN 6자리를 눌러 주세요' : 'PIN을 한 번 더 눌러 주세요'}</h2>
    <p class="sub">같은 숫자(111111)나 연속된 숫자(123456)는 쓸 수 없어요.</p>${pinDots(L.pin.length)}${err}${keypad()}
    <p class="pinnote">🔒 PIN은 담당자도 알 수 없고, 입력한 숫자 그대로 저장되지 않아요. 잊어버리면 <b>총무국장 이재익(055-751-0736)</b>에게 PIN 초기화를 요청해 새로 만들면 돼요.</p>
    <button type="button" class="fix" id="toFirst" style="align-self:center">처음으로</button>`;
  if (L.mode === 'consent') return `<h2>개인정보 수집·이용 동의</h2><p class="sub">계속 쓰려면 동의가 필요해요.</p>${PRIVACY}
    <label class="agree"><input type="checkbox" id="l_agree" ${L.agree ? 'checked' : ''}><span>개인정보 수집·이용에 동의해요 (필수)</span></label>${err}
    <button type="button" class="btn" id="doAgree">동의하고 계속</button><button type="button" class="fix" id="logout" style="align-self:center">로그아웃</button>`;
  // 사번 입력 → PIN 키패드
  if (!L.empOk) return `<picture><source srcset="logo-dark.png" media="(prefers-color-scheme: dark)"><img src="logo.png" alt="한국승강기안전공단노동조합" class="brand"></picture><h2>여비·활동비 청구</h2>
    <button type="button" class="firstcard" id="toFirst"><span class="fc-t">처음 사용하시나요? <b>가입하기</b></span><span class="fc-s">앱을 처음 쓰면 여기를 눌러 사번·이름을 확인하고 PIN 6자리를 만들어요.</span><span class="fc-go" aria-hidden="true">›</span></button>
    <label class="field"><span>이미 가입했다면 사번으로 로그인</span><input class="in" id="l_emp" inputmode="numeric" autocomplete="username" placeholder="사번 8자리 입력" value="${esc(L.emp)}"></label>
    ${err}<button type="button" class="btn" id="toPinLogin">다음</button>
    <p class="pinnote">🔒 PIN은 담당자도 알 수 없고, 입력한 숫자 그대로 저장되지 않아요. 잊어버리면 <b>총무국장 이재익(055-751-0736)</b>에게 PIN 초기화를 요청해 새로 만들면 돼요.</p>`;
  return `<h2>PIN 6자리를 눌러 주세요</h2><p class="sub">사번 ${esc(L.emp)} <button type="button" class="fix" id="changeEmp">다른 사번</button></p>
    ${pinDots(L.pin.length)}${err}${L.busy ? '<div class="spin" role="status" aria-label="로그인 중"></div>' : keypad()}
    <p class="hint">5번 틀리면 잠겨요.</p><p class="pinnote">🔒 PIN은 담당자도 알 수 없고, 입력한 숫자 그대로 저장되지 않아요. 잊어버리면 <b>총무국장 이재익(055-751-0736)</b>에게 PIN 초기화를 요청해 새로 만들면 돼요.</p>`;
}

// ══ 지부 활동비 (출장 청구와 따로: 탭 · 목록 · 차례 입력 · 보기) ══
// 고치는 중인 내용은 S.a 에 둠 (출장의 S.f 와 섞이지 않게)
const ACT_MAX_PHOTOS = 20, ACT_MAX_PEOPLE = 999, ACT_MAX_AMOUNT = 99999999;   // 서버 제한과 같게
const readTab = () => { try { return localStorage.getItem('home-tab') === 'act' ? 'act' : 'trip'; } catch (_) { return 'trip'; } };
const homeTabs = () => `<div class="tabs" role="group" aria-label="청구 종류">${[['trip', '출장 여비'], ['act', '지부 활동비']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${S.tab === k}">${l}</button>`).join('')}</div>`;
const actDraftKey = id => 'act-draft:' + S.me.emp_no + ':' + (id || 'new');
const actSave = () => { if (S.a) try { localStorage.setItem(actDraftKey(S.a.id), JSON.stringify(S.a)); S.savedAt = Date.now(); } catch (_) { /* 저장 못 해도 진행 */ } };
const actDrop = id => { try { localStorage.removeItem(actDraftKey(id)); } catch (_) { /* 무시 */ } };
// 새로 열면 사라지는 blob: 미리보기는 이름만 보여 줌
function actLoad(id) {
  try {
    const d = JSON.parse(localStorage.getItem(actDraftKey(id)) || 'null');
    if (!d || !Array.isArray(d.proofs) || !Array.isArray(d.receipts)) return null;
    [...d.proofs, ...d.receipts].forEach(p => { if (String(p.thumb).startsWith('blob:')) p.thumb = ''; });
    if (!Array.isArray(d.att)) d.att = attFrom(d.typed);
    return d;
  } catch (_) { return null; }
}
// 참석자 명단 (서버에는 한 줄씩 "직책 | 성명"으로 보냄)
const attFrom = t => { const l = parseAttendees(t); return l.length ? l : [{ title: '', name: '' }]; };
const attDone = a => a.att.filter(r => r.title.trim() && r.name.trim());
const attText = a => attDone(a).map(r => `${r.title.trim()} | ${r.name.trim()}`).join('\n');
const actBlank = () => ({ id: null, role: '', date: '', time: '', place: '', people: '', content: '', amount: '', att: [{ title: '', name: '' }], proofs: [], receipts: [],
  bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name });
// 보완요청 청구 → 고치는 내용 (이전 사진은 kept)
function actFromClaim(c) {
  const old = kind => c.files.filter(x => x.kind === kind).map(x => ({ path: x.path, name: x.name, thumb: x.url, kept: true }));
  return { id: c.id, role: c.role, date: c.act_date, time: c.act_time || '', place: c.place, people: String(c.people), content: c.content,
    amount: commas(c.amount), att: attFrom(c.typed), other: c.account !== S.me.account || c.holder !== S.me.holder, proofs: old('proof'), receipts: old('receipt'), bank: c.bank, account: c.account, holder: c.holder };
}
const actGroup = () => { const b = S.branches.find(x => x.name === S.me.branch); return b ? branchGroup(b.region) : ''; };
const actChip = c => c.paid_on ? '<span class="chip ok">지급</span>'
  : { '제출': '<span class="chip mute">확인 중</span>', '보완요청': '<span class="chip warn">보완요청</span>', '확인완료': '<span class="chip ok">확인완료</span>' }[c.status] || '';

// ── 목록 ──
async function actFetchList() {
  const seq = ++S.actSeq; S.acts = null; S.actErr = '';
  let items = null, err = '';
  try { items = (await api('act.list')).items; } catch (e) { err = e.message; }
  if (seq !== S.actSeq) return;
  S.acts = items; S.actErr = err;
  if (S.view === 'home') render();
}
function actHomeHtml() {
  if (S.acts === undefined) actFetchList();
  const card = c => `<button type="button" class="trip trip2 ${c.status === '보완요청' ? '' : 'mute'}" data-actid="${esc(c.id)}">
      <span class="t1"><b>${esc(c.place)}</b>${actChip(c)}</span>
      <span class="meta">${md(c.act_date)} · ${esc(c.role)} · ${won(c.amount)}${c.paid_on ? ` · ${md(c.paid_on)} 지급` : ''}</span>
      ${c.status === '보완요청' ? `<span class="memo">${esc(c.fix_memo || '담당자 메모를 확인해 주세요.')}</span>` : ''}
      <span class="go"><span>${c.status === '보완요청' ? '고쳐서 다시 내기' : c.status === '제출' ? '제출 내용 보기' : '청구서 보기'}</span><span aria-hidden="true">›</span></span></button>`;
  return `<div class="homehd"><h1>지부 활동비</h1></div><p class="sub">${esc(S.me.name)} 님 · 지부장·대의원만 청구할 수 있어요</p>
    <button type="button" class="btn" id="actNew">새 활동비 청구</button>
    ${S.actErr ? `<div class="note bad" role="alert">${esc(S.actErr)}</div><button type="button" class="btn line sm" id="actRetry">다시 불러오기</button>`
      : !S.acts ? '<div class="spin" role="status" aria-label="불러오는 중"></div>'
      : S.acts.length ? `<div class="sect">내 활동비 청구</div>${S.acts.map(card).join('')}` : '<div class="note">아직 낸 활동비 청구가 없어요. [새 활동비 청구]를 눌러 청구해 주세요.</div>'}
    ${homeFoot()}`;
}
function actGoHome() { S.view = 'home'; S.tab = 'act'; S.a = null; S.savedAt = 0; S.acts = undefined; render(); scrollTop(); }

// ── 차례 입력 (7단계) ──
const actIn = (k, label, attr = '', cls = '') => `<label class="field"><span>${label}</span><input class="in ${cls}" id="a_${k}" data-ak="${k}" value="${esc(S.a[k])}" ${attr}></label>`;
const actArea = (k, label, attr = '') => `<label class="field"><span>${label}</span><textarea class="in" id="a_${k}" data-ak="${k}" rows="5" maxlength="2000" ${attr}>${esc(S.a[k])}</textarea></label>`;
const actPhotos = (k, label) => `${thumbs(S.a[k], k)}${photoBtn(label, `data-aup="${k}"`, S.a[k].length > 0)}`;
const between = (v, max) => { const s = String(v).replaceAll(',', '').trim(); return /^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= max; };   // activityCheck와 같은 정수 규칙
const actInput7 = a => ({ role: a.role, date: a.date, time: '', place: a.place.trim(), people: a.people.trim(), content: a.content.trim(),
  amount: a.amount, typed: attText(a), bank: a.bank.trim(), account: a.account.trim(), holder: a.holder.trim() });
const capOf = a => actCap(a.role, between(a.people, ACT_MAX_PEOPLE) ? num(a.people) : 0);
const capText = a => !ACT_PER_PERSON[a.role] || !between(a.people, ACT_MAX_PEOPLE) ? '참석 인원을 넣으면 청구할 수 있는 최대 금액을 알려 드려요.'
  : `최대 청구 금액: <b>${won(capOf(a))}</b> (${a.role} · 참석 인원 ${num(a.people)}명 × ${won(ACT_PER_PERSON[a.role])})`;
const accountWhy = a => !a.bank.trim() || !a.account.trim() || !a.holder.trim() ? '입금 계좌 정보를 모두 입력해 주세요'
  : !/^[\d-]{6,30}$/.test(a.account.trim()) ? '계좌번호는 숫자와 - 만 입력해 주세요' : '';
function actReviewWhy() {
  const a = S.a;
  try { activityCheck({ ...actInput7(a), proofs: a.proofs.length, receipts: a.receipts.length }); } catch (e) { return e.message; }
  if (a.proofs.length + a.receipts.length > ACT_MAX_PHOTOS) return `사진은 한 청구에 ${ACT_MAX_PHOTOS}장까지 올릴 수 있어요`;
  return accountWhy(a);
}
function actSteps() {
  const a = S.a;
  const step = (id, t, why, body) => ({ id, t, ok: () => !why() && !S.uploading, why: () => S.uploading ? '사진을 올리는 중이에요. 잠시만 기다려 주세요' : why(), body });
  return [
    step('role', '직책', () => ACT_ROLES.includes(a.role) ? '' : '직책을 골라 주세요',
      () => `<h2>어떤 직책으로 청구하나요?</h2><p class="sub">지부장·대의원만 청구할 수 있어요.</p>${ch('actRole', ACT_ROLES.map(r => [r]), 'two', a.role)}<div class="note">${esc(ACT_BUDGET_NOTE)}</div>`),
    step('when', '일자·장소', () => !/^\d{4}-\d{2}-\d{2}$/.test(a.date) ? '활동 일자를 골라 주세요' : !a.place.trim() ? '활동 장소를 넣어 주세요' : '',
      () => `<h2>언제, 어디서 활동하셨나요?</h2>${actIn('date', '활동 일자', 'type="date"')}${actIn('place', '활동 장소', 'maxlength="60" placeholder="예: 대전지사 회의실"')}`),
    step('who', '인원·내용', () => !between(a.people, ACT_MAX_PEOPLE) ? '참석 인원(조합원만)을 1명에서 999명 사이로 넣어 주세요' : !a.content.trim() ? '활동 내용을 넣어 주세요' : '',
      () => `<h2>누구와 무엇을 하셨나요?</h2><p class="sub">참석 인원은 조합원만 세어 주세요.</p>${actIn('people', '참석 인원 (조합원만)', 'inputmode="numeric" maxlength="4" placeholder="예: 12"', 'r')}
        <div class="note" id="actCap">${capText(a)}</div>
        ${actArea('content', '지부활동 내용', 'placeholder="예: 지부 조합원 간담회 (근무환경 의견 모으기)"')}`),
    step('amount', '사용 금액', () => !between(a.amount, ACT_MAX_AMOUNT) ? '사용 금액을 1원에서 99,999,999원 사이로 넣어 주세요'
        : num(a.amount) > capOf(a) ? `사용 금액은 최대 ${won(capOf(a))}까지 청구할 수 있어요` : a.other ? accountWhy(a) : '',
      () => `<h2>얼마를 쓰셨나요?</h2><p class="sub">영수증에 적힌 금액을 넣어 주세요.</p>${actIn('amount', '사용 금액 (원)', 'inputmode="numeric" maxlength="11" placeholder="예: 120,000"', 'r')}
        <div class="note" id="actCap">${capText(a)}</div>
        <label class="agree"><input type="checkbox" id="actOther" ${a.other ? 'checked' : ''}><span>본인 계좌가 아니에요 (다른 계좌로 받기)</span></label>
        ${a.other ? `<div class="card">${actIn('bank', '은행명', 'maxlength="30" placeholder="예: 농협"')}${actIn('account', '계좌번호', 'inputmode="numeric" maxlength="30" placeholder="숫자와 - 만"')}${actIn('holder', '예금주', 'maxlength="30"')}</div>` : ''}`),
    step('proof', '활동 증빙', () => a.att.some(r => !r.title.trim() !== !r.name.trim()) ? '참석자 명단의 직책과 성명을 모두 적어 주세요'
        : a.proofs.length || attDone(a).length ? '' : '활동 증빙 사진을 올리거나 참석자 명단을 1명 이상 적어 주세요',
      () => `<h2>활동 증빙을 올려 주세요</h2><p class="sub">활동 사진이나 참석자 서명부를 찍어 올려 주세요. 사진이 없으면 아래 참석자 명단만 적어도 돼요.</p>${actPhotos('proofs', '활동 증빙 사진')}
        <div class="sect">참석자 명단</div>
        <div class="note">사진이 없거나 참석자 서명을 받기 어려우면 참석자 명단을 적어 주세요. <b>참석자 명단에는 조합원만 적어 주세요.</b></div>
        <div class="att"><div class="atth"><span>직책</span><span>성명</span><span></span></div>
          ${a.att.map((r, i) => `<div class="attr"><input class="in" data-att="${i}" data-af="title" value="${esc(r.title)}" maxlength="30" aria-label="${i + 1}번째 참석자 직책"${i ? '' : ' placeholder="예: ○○지사 대의원"'}>
            <input class="in" data-att="${i}" data-af="name" value="${esc(r.name)}" maxlength="20" aria-label="${i + 1}번째 참석자 성명"${i ? '' : ' placeholder="예: 홍길동"'}>
            <button type="button" class="attx" data-attdel="${i}" aria-label="${i + 1}번째 참석자 지우기">✕</button></div>`).join('')}</div>
        ${a.att.length < ACT_MAX_ATTENDEES ? '<button type="button" class="btn line sm" id="attAdd">+ 참석자 추가</button>' : ''}`),
    step('receipt', '영수증', () => a.receipts.length ? '' : '영수증 사진을 1장 이상 올려 주세요',
      () => `<h2>영수증을 올려 주세요</h2><p class="sub">카드전표나 현금영수증을 찍어 올려 주세요.</p>${actPhotos('receipts', '영수증 사진')}`),
    step('review', '확인·제출', actReviewWhy, actReviewScreen),
  ];
}
function actRows(rows, go) {
  return rows.map(([label, value, step]) => `<div class="l"><span>${label}</span><b style="white-space:pre-wrap">${esc(value)}</b>${go && step ? `<button type="button" class="fix" data-go="${step}">수정</button>` : ''}</div>`).join('');
}
function actReviewScreen() {
  const a = S.a;
  return `<h2>이대로 제출할까요?</h2><p class="sub">${[a.date && md(a.date), a.place.trim()].filter(Boolean).map(esc).join(' · ')}</p>
    ${S.error ? `<div class="note bad" role="alert" id="err">${esc(S.error)}</div>` : ''}
    <div class="total"><span>청구 금액</span><strong>${won(num(a.amount))}</strong></div>
    <div class="sum">${actRows([['소속/지부', [S.me.branch, actGroup()].filter(Boolean).join(' · ')], ['성명', S.me.name]])}
      ${actRows([['직책', a.role, 'role'], ['활동 일자', a.date && md(a.date), 'when'], ['장소', a.place, 'when'],
        ['참석 인원 (조합원만)', `${a.people}명`, 'who'], ['활동 내용', a.content, 'who'], ['활동 증빙', [a.proofs.length && `사진 ${a.proofs.length}장`, attDone(a).length && `참석자 명단 ${attDone(a).length}명`].filter(Boolean).join(' · '), 'proof'],
        ['영수증', `${a.receipts.length}장`, 'receipt']], true)}</div>
    <div class="sum">${actRows([[a.other ? '입금 계좌 (본인 계좌 아님)' : '입금 계좌', `${a.bank} ${a.account} (${a.holder})`, 'amount']], true)}</div>
    ${a.other ? '<div class="note warn">본인 계좌가 아니면 담당자가 확인해요.</div>' : ''}
    <div class="savedsig">${sigSrc() ? `<img src="${esc(sigSrc())}" alt="서명">` : ''}<span>저장된 서명으로 서명해요. 제출하면 청구서 PDF가 만들어져 담당자에게 가요.</span></div>`;
}
async function actSubmit() {
  const a = S.a; if (S.busy || actReviewWhy() || S.uploading) return;
  S.busy = true; S.error = ''; render();
  const fresh = list => list.filter(p => !p.kept).map(p => ({ path: p.path, name: p.name }));
  try {
    const body = { ...actInput7(a), proofs: fresh(a.proofs), receipts: fresh(a.receipts), keep: [...a.proofs, ...a.receipts].filter(p => p.kept).map(p => p.path) };
    if (a.id) body.id = a.id;
    if (a.other) body.other_account = true;
    const r = await api('act.submit', body);
    actDrop(a.id);
    if (!a.other) Object.assign(S.me, { bank: body.bank, account: body.account, holder: body.holder });
    S.actDone = { ...r, amount: num(a.amount) }; S.a = null; S.savedAt = 0; S.view = 'actDone';
  } catch (e) { S.error = e.message; }
  S.busy = false; render(); if (S.view === 'actDone') scrollTop();
}
const actDoneHtml = () => `<div class="doneBox"><div class="okc">✓</div><h2>제출 완료</h2><p class="sub">총 ${won(S.actDone.amount)}<br>담당자가 검토해요. 담당자가 보완요청을 하면 활동비 목록에서 볼 수 있어요.</p>
  ${S.actDone.pdf ? '<button type="button" class="btn line" id="actPdf">청구서 PDF 받기</button>' : ''}<button type="button" class="btn ghost" id="actHome">활동비 목록으로</button></div>`;

// ── 낸 청구 보기 ──
async function actOpen(id) {
  S.view = 'actView'; S.actClaim = null; S.actId = id; render(); scrollTop();
  try {
    const c = await api('act.view', { id });
    if (S.view !== 'actView' || S.actId !== id) return;
    S.actClaim = c; render();
  } catch (e) { toast(e.message); if (S.view === 'actView') actGoHome(); }
}
const attTable = list => list.length ? `<div class="sect">참석자 명단 (${list.length}명)</div><div class="att view"><div class="atth"><span>직책</span><span>성명</span></div>${list.map(r => `<div class="attr"><span>${esc(r.title)}</span><span>${esc(r.name)}</span></div>`).join('')}</div>` : '';
function actViewHtml() {
  const c = S.actClaim;
  if (!c) return '<div class="spin" role="status" aria-label="불러오는 중"></div>';
  const open = ['제출', '보완요청'].includes(c.status) && !c.paid_on;
  const shots = (kind, label) => { const list = c.files.filter(x => x.kind === kind);
    return list.length ? `<div class="sect">${label}</div><div class="thumbs">${list.map(x => `<a class="thumb" href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.url)}" alt="${esc(x.name)}"></a>`).join('')}</div>` : ''; };
  return `<h2>${esc(c.place)}</h2><p class="sub">${md(c.act_date)} · ${esc(c.role)} ${actChip(c)}</p>
    ${c.status === '보완요청' ? `<div class="note bad"><b>보완요청</b><br>${esc(c.fix_memo || '담당자 메모를 확인해 주세요.')}</div>` : ''}
    <div class="sum">${actRows([['청구금액', won(c.amount)], ...(c.paid_on ? [['지급일', md(c.paid_on)]] : []), ['소속/지부', [c.branch, c.branch_group].filter(Boolean).join(' · ')],
      ['활동 일자', md(c.act_date)], ['장소', c.place], ['참석 인원 (조합원만)', `${c.people}명`], ['활동 내용', c.content],
      ...(c.typed && !parseAttendees(c.typed).length ? [['타이핑 기록', c.typed]] : []), ['입금 계좌', `${c.bank} ${c.account} (${c.holder})`]])}</div>
    ${attTable(parseAttendees(c.typed))}${shots('proof', '활동 증빙')}${shots('receipt', '영수증')}
    ${c.pdf ? '<button type="button" class="btn line" id="actPdf">청구서 PDF 받기</button>' : ''}
    ${open && c.status === '보완요청' ? '<button type="button" class="btn" id="actRedo">수정 후 다시 제출</button>' : ''}
    ${open ? '<button type="button" class="btn ghost danger" id="actDel">이 청구 지우기</button><p class="sub" style="text-align:center;margin-top:-4px">잘못 올렸다면 지우고 처음부터 다시 청구할 수 있어요.</p>'
      : '<div class="note ok">확인이 끝났어요. 고칠 것이 있으면 담당자에게 말해 주세요.</div>'}`;
}

// ── 눌림 · 입력 · 사진 ──
function actStart(form, resumed) {
  S.a = form; S.view = 'act'; S.cur = 0; S.error = ''; S.savedAt = 0; render(); scrollTop();
  if (resumed) toast('쓰던 내용을 이어서 해요');
}
async function actClick(el) {
  if (S.busy) return;
  if (el.dataset.tab) { S.tab = el.dataset.tab; S.acts = undefined; try { localStorage.setItem('home-tab', S.tab); } catch (_) { /* 무시 */ } return render(); }
  if (el.dataset.actid) return actOpen(el.dataset.actid);
  if (el.id === 'actNew') { const d = actLoad(null); return actStart(d || actBlank(), !!d); }
  if (el.id === 'actRetry') { S.acts = undefined; return render(); }
  if (el.id === 'actHome') return actGoHome();
  if (el.id === 'actPdf') { const v = S.view === 'actDone' ? S.actDone : S.actClaim; return savePdf(v.pdf, v.pdf_name); }
  if (el.id === 'actDel') {
    if (!confirm('이 청구를 지울까요?\n올린 사진과 청구서 PDF도 함께 지워지고 되돌릴 수 없어요.\n지운 뒤에는 처음부터 다시 청구하면 돼요.')) return;
    const id = S.actClaim.id;
    try { await api('act.delete', { id }); } catch (e) { return toast(e.message); }
    actDrop(id); actGoHome(); return toast('청구를 지웠어요. 다시 청구할 수 있어요.');
  }
  if (el.id === 'actRedo') {   // 다시 내다가 나갔으면 고치던 내용으로 이어서 (사진 주소는 새로 받은 것으로)
    const c = S.actClaim, key = `${c.status}|${c.fix_memo || ''}|${c.submitted_at}`, d = actLoad(c.id), resumed = !!d && d.redoOf === key;
    if (resumed) for (const p of [...d.proofs, ...d.receipts]) if (p.kept) p.thumb = c.files.find(x => x.path === p.path)?.url || '';
    return actStart(resumed ? d : { ...actFromClaim(c), redoOf: key }, resumed);
  }
  // 여기부터는 차례 입력 화면
  if (el.classList.contains('choice')) { S.a.role = el.dataset.v; actSave(); return render(); }
  if (el.dataset.go) { S.cur = actSteps().findIndex(s => s.id === el.dataset.go); S.error = ''; render(); return scrollTop(); }
  if (el.dataset.del) { S.a[el.dataset.del].splice(+el.dataset.i, 1); actSave(); return render(); }
  if (el.id === 'attAdd') { S.a.att.push({ title: '', name: '' }); actSave(); render(); document.querySelector(`[data-att="${S.a.att.length - 1}"]`)?.focus(); return; }
  if (el.dataset.attdel) { S.a.att.splice(+el.dataset.attdel, 1); if (!S.a.att.length) S.a.att.push({ title: '', name: '' }); actSave(); return render(); }
}
function actType(t) {
  if (t.dataset.att !== undefined && !S.busy) { const r = S.a.att[+t.dataset.att]; if (r) { t.value = t.value.replace(/[|\n]/g, ''); r[t.dataset.af] = t.value; actSave(); refresh(); } return; }
  const k = t.dataset.ak; if (!k || S.busy) return;
  if (k === 'amount') t.value = commas(t.value);
  S.a[k] = t.value; actSave(); refresh();
  if ((k === 'people' || k === 'amount') && $('actCap')) $('actCap').innerHTML = capText(S.a);
}
async function actUpload(t) {
  const a = S.a, k = t.dataset.aup, lab = t.closest('.photo'); lab?.classList.add('busy');
  S.uploading++; refresh();
  try {
    for (const file of [...t.files]) {
      if (a.proofs.length + a.receipts.length >= ACT_MAX_PHOTOS) { toast(`사진은 한 청구에 ${ACT_MAX_PHOTOS}장까지 올릴 수 있어요`); break; }
      a[k].push(await upload(file, k === 'proofs' ? '활동 증빙' : '영수증'));
      if (S.a === a) actSave();
    }
  } catch (e) { toast(e.message); }
  S.uploading--;
  // 사진이 올라가는 동안 글을 쓰고 있었으면, 다시 그린 뒤에도 그 칸에서 계속 쓰게
  const f = document.activeElement, sel = f?.id ? '#' + f.id : f?.dataset?.att !== undefined ? `[data-att="${f.dataset.att}"][data-af="${f.dataset.af}"]` : '';
  const pos = sel && typeof f.selectionStart === 'number' ? f.selectionStart : null;
  render();
  const g = sel && document.querySelector(sel);
  if (g) { g.focus(); if (pos != null) try { g.setSelectionRange(pos, pos); } catch (_) { /* 날짜 칸 등 */ } }
}

// ══ 그리기 ══
function screens() { return S.view === 'setup' ? setupScreens() : S.view === 'claim' ? claimScreens() : S.view === 'act' ? actSteps() : []; }
function render() {
  const flow = screens();
  $('foot').hidden = !flow.length; $('barW').hidden = !flow.length;
  $('back').disabled = S.view === 'login' || S.view === 'home' || S.view === 'boot';
  $('cnt').textContent = ''; $('top').classList.remove('home');
  if (S.view === 'boot') { $('scr').innerHTML = '<div class="spin" role="status" aria-label="불러오는 중"></div>'; $('ttl').textContent = '여비·활동비 청구'; return; }
  if (S.view === 'login') {
    $('ttl').textContent = S.login.mode === 'login' ? '로그인' : S.login.mode === 'consent' ? '동의' : '가입';
    $('back').disabled = S.login.mode === 'login' && !S.login.empOk;
    $('scr').innerHTML = loginHtml(); return;
  }
  if (S.view === 'home') { $('ttl').textContent = S.tab === 'act' ? '지부 활동비' : '내 출장'; $('top').classList.add('home'); $('scr').innerHTML = homeTabs() + (S.tab === 'act' ? actHomeHtml() : homeHtml()); return; }
  if (S.view === 'actView') { $('ttl').textContent = '청구 내용'; $('scr').innerHTML = actViewHtml(); return; }
  if (S.view === 'actDone') { $('ttl').textContent = '제출 완료'; $('scr').innerHTML = actDoneHtml(); return; }
  if (S.view === 'trip') { $('ttl').textContent = '청구 내용'; $('scr').innerHTML = S.tripView ? tripHtml(S.trip, S.tripView) : '<div class="spin"></div>'; return; }
  if (S.view === 'done') {
    $('ttl').textContent = '제출 완료';
    $('scr').innerHTML = `<div class="doneBox"><div class="okc">✓</div><h2>제출 완료</h2><p class="sub">총 ${won(S.done.totals.total)}<br>담당자가 검토해요. 규정에 맞게 담당자가 수정하거나 보완요청을 하면 출장 목록에서 볼 수 있어요.</p>
      ${S.done.pdf ? `<button type="button" class="btn line" id="savePdf">청구서 PDF 받기</button>` : ''}<button type="button" class="btn ghost" id="home">출장 목록으로</button></div>`;
    return;
  }
  S.cur = Math.max(0, Math.min(S.cur, flow.length - 1));
  const s = flow[S.cur];
  $('ttl').textContent = s.t;
  $('cnt').textContent = `${S.cur + 1} / ${flow.length}`;
  $('bar').style.width = ((S.cur + 1) / flow.length * 100) + '%';
  $('back').disabled = (S.view === 'setup' && S.cur === 0 && !profileDone()) || (S.view === 'act' && S.busy);   // 첫 설정은 건너뛸 수 없음 · 보내는 중엔 못 나감
  $('scr').innerHTML = s.body();
  $('next').textContent = s.id === 'review' ? (S.busy ? '제출하는 중…' : '제출하기') : s.id === 'sign' ? '저장하기' : '다음';
  refresh();
  if ($('pad')) bindPad();
  if (S.view === 'claim') document.querySelectorAll('[data-lmap]').forEach(el => drawMap(el, S.f.legs[+el.dataset.lmap].path));
  if ($('lmap') && S.view === 'claim') { const m = s.id.match(/^leg(\d+)$/); if (m) drawMap($('lmap'), S.f.legs[+m[1]].path); }
  if ($('err')) $('err').scrollIntoView({ block: 'center' });
}
// 아래 막대: [다음] 버튼, 못 넘어가는 이유, 예상 금액·자동 저장 시각
function refresh() {
  const flow = screens(); if (!flow.length) return;
  const s = flow[S.cur]; const ok = !!s.ok() && !S.busy;
  $('next').disabled = !ok;
  $('hint').className = ok ? 'hint' : 'hint bad';
  $('hint').textContent = ok || S.busy ? '' : (s.why && s.why()) || '';
  let info = '';
  if (S.view === 'claim' && s.id !== 'review') {
    const p = preview(S.f);
    if (!p.error) info = `예상 청구금액 <b>${won(p.totals.total)}</b>`;
  }
  if ((S.view === 'claim' || S.view === 'act') && S.savedAt) {
    const t = new Date(S.savedAt);
    info += `${info ? ' · ' : ''}자동 저장됨 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  }
  $('info').innerHTML = info; $('info').hidden = !info;
}
const scrollTop = () => window.scrollTo({ top: 0 });

// ══ 움직이기 ══
async function next() {
  const flow = screens(), s = flow[S.cur];
  if (S.view === 'setup' && s.id === 'sign') return saveSetup();
  if (S.view === 'claim' && s.id === 'review') return submit();
  if (S.view === 'act') { if (s.id === 'review') return actSubmit(); S.cur++; actSave(); render(); return scrollTop(); }
  if (S.view === 'claim' && s.id === 'trans') {   // 길찾기는 교통을 고른 뒤 한 번에
    S.cur++; render(); scrollTop();
    await Promise.all(S.f.legs.filter(moving).map(findRoute)); saveDraft(); render(); return;
  }
  S.cur++; saveDraft(); render(); scrollTop();
}
function back() {
  if (S.view === 'setup' && S.cur === 0 && !profileDone()) return;
  if (S.view === 'login') {
    const L = S.login; L.err = ''; L.pin = '';
    if (L.mode === 'consent') { sb.auth.signOut(); S.me = null; S.login = { mode: 'login', emp: L.emp || '', name: '', err: '', pin: '', empOk: false }; return render(); }
    if (L.mode === 'newpin2') L.mode = 'newpin'; else if (L.mode === 'newpin' || L.mode === 'first') L.mode = 'login'; else L.empOk = false;
    return render();
  }
  if (S.view === 'trip') { S.view = 'home'; return render(); }
  if (S.view === 'actView' || S.view === 'actDone') return actGoHome();
  if (S.view === 'act') {
    if (S.busy) return;
    if (S.cur > 0) { S.cur--; S.error = ''; render(); return scrollTop(); }
    return S.a.id ? actOpen(S.a.id) : actGoHome();
  }
  if (S.view === 'done') { S.view = 'home'; return loadMe().then(render); }
  if (S.cur > 0) { S.cur--; S.error = ''; render(); scrollTop(); return; }
  S.view = 'home'; S.editLeg = null; render();
}
async function saveSetup() {
  const st = S.setup; S.busy = true; refresh();
  try {
    const body = { branch: st.branch, bank: st.bank.trim(), account: st.account.trim(), holder: st.holder.trim() };
    if (st.drawn) body.signature = $('pad').toDataURL('image/png');
    await api('profile', body);
    await loadMe(); S.view = 'home'; toast('내 정보를 저장했어요');
  } catch (e) { toast(e.message); }
  S.busy = false; render();
}
async function submit() {
  const f = S.f; S.busy = true; S.error = ''; render();
  if (f.ab) return submitAbroad(f);
  try {
    const rows = toRows(f);
    const receipts = [
      ...f.legs.flatMap((l, i) => l.receipts.filter(r => !r.kept).map((r, k) => ({ row: i, path: r.path, name: `${i + 1}구간 ${tl(l.transport)} ${l.transport === 'KTX' || l.transport === '버스' ? '승차권' : l.road === '고속도로' ? '통행료·하이패스' : l.road === '국도' ? '주유 영수증' : '영수증'}${l.receipts.length > 1 ? ' ' + (k + 1) : ''} (${md(l.date)}${f.legs.filter(x => sharedOk(x) && x.proofWith === i).map(x => ' · ' + md(x.date)).join('')}${f.legs.some(x => sharedOk(x) && x.proofWith === i) ? ' 함께' : ''})` }))),
      ...Object.entries(f.days).filter(([d]) => preOn(f) || d !== preDate()).flatMap(([d, x]) => x.lodgingReceipts.map((r, k) => ({ path: r.path, name: `숙박 영수증 ${md(d)}${k ? ' ' + (k + 1) : ''}` }))),
    ].filter(r => !String(r.path).startsWith(S.trip.id));
    const proofs = f.legs.map((l, i) => l.proof && !l.proof.kept ? { row: i, path: l.proof.path, name: `${i + 1}구간 경로 캡처` } : null).filter(Boolean);
    const bases = [];   // 같은 구간 열차·버스 요금 화면은 이제 받지 않음 (서버가 찾음)
    const keep = [...f.keptFiles.map(x => x.path), ...f.legs.flatMap(l => l.receipts.filter(r => r.kept).map(r => r.path)), ...f.legs.filter(l => l.proof?.kept).map(l => l.proof.path), ...f.legs.filter(l => l.baseProof?.kept).map(l => l.baseProof.path)];
    const r = await api('submit', { trip_id: S.trip.id, category: f.category, categoryEtc: f.categoryEtc, innerHours: f.innerHours, noDouble: f.noDouble === true,
      fareReason: fareReasonOf(f), fareReasonDetail: f.fareReasonDetail || '', preNightReason: preOn(f) ? f.preNight.reason.trim() : '', bases, branch: f.branch, bank: f.bank, account: f.account, holder: f.holder, rows, receipts, proofs, keep,
      keepRows: f.legs.flatMap((l, i) => l.receipts.filter(r => r.kept).map(r => ({ path: r.path, row: i }))) });
    dropDraft(S.trip.id);
    S.done = r; S.view = 'done';
  } catch (e) { S.error = e.message; }
  S.busy = false; render(); if (S.view === 'done') scrollTop();
}

// 국외: 줄 순서 = 출장 날짜들 → 교통비 (서버 computeAbroad와 같은 순서)
async function submitAbroad(f) {
  try {
    const ds = Object.keys(f.ab.days), n = ds.length;
    const pick = (list, row, name) => list.filter(r => !r.kept).map((r, k) => ({ row, path: r.path, name: name + (list.length > 1 ? ' ' + (k + 1) : '') }));
    const receipts = [
      ...ds.flatMap((d, i) => pick(f.ab.days[d].receipts, i, `숙박 영수증 ${md(d)}`)),
      ...f.ab.fares.flatMap((x, k) => pick(x.receipts, n + k, `교통비 ${x.desc} (${md(x.date)})`)),
    ];
    const keep = [...f.keptFiles.map(x => x.path), ...ds.flatMap(d => f.ab.days[d].receipts.filter(r => r.kept).map(r => r.path)),
      ...f.ab.fares.flatMap(x => x.receipts.filter(r => r.kept).map(r => r.path))];
    const r = await api('submit', { trip_id: S.trip.id, category: '국외', noDouble: f.noDouble === true, branch: f.branch, bank: f.bank, account: f.account, holder: f.holder,
      abroad: abInput(f), receipts, proofs: [], keep,
      keepRows: [...ds.flatMap((d, i) => f.ab.days[d].receipts.filter(r => r.kept).map(r => ({ path: r.path, row: i }))),
        ...f.ab.fares.flatMap((x, k) => x.receipts.filter(r => r.kept).map(r => ({ path: r.path, row: n + k })))] });
    dropDraft(S.trip.id);
    S.done = r; S.view = 'done';
  } catch (e) { S.error = e.message; }
  S.busy = false; render(); if (S.view === 'done') scrollTop();
}

// ══ 화면 안 눌림 ══
$('next').onclick = () => next();
$('back').onclick = () => back();
$('scr').addEventListener('click', async e => {
  const el = e.target.closest('button, [data-trip]'); if (!el) return;
  if (S.view === 'act' || S.view === 'actView' || S.view === 'actDone' || el.dataset.tab || el.dataset.actid || el.id === 'actNew' || el.id === 'actRetry') return actClick(el);
  const f = S.f, L = S.login;
  // 로그인
  if (el.id === 'toFirst') { Object.assign(L, { mode: 'first', err: '', pin: '', pin1: '' }); return render(); }
  if (el.id === 'toLogin') { Object.assign(L, { mode: 'login', err: '', pin: '', empOk: false }); return render(); }
  if (el.id === 'toPinLogin') { L.emp = $('l_emp').value.trim(); if (!L.emp) { L.err = '사번을 넣어 주세요.'; return render(); } L.empOk = true; L.err = ''; L.pin = ''; return render(); }
  if (el.id === 'changeEmp') { L.empOk = false; L.pin = ''; L.err = ''; return render(); }
  if (el.id === 'toPin') return toNewPin();
  if (el.dataset.key) return pinKey(el.dataset.key);
  if (el.id === 'doAgree') return doAgree();
  if (el.id === 'logout') { await sb.auth.signOut(); S.me = null; S.login = { mode: 'login', emp: L?.emp || '', name: '', err: '', pin: '', empOk: !!L?.emp }; S.view = 'login'; return render(); }
  if (el.id === 'editMe') return startSetup();
  if (el.id === 'morePast') { S.morePast = true; return render(); }
  if (el.id === 'home') { S.view = 'home'; await loadMe(); return render(); }
  if (el.dataset.trip) return openTrip(el.dataset.trip);
  if (el.id === 'savePdf') { const v = S.view === 'done' ? S.done : S.tripView; return savePdf(v.pdf, v.pdf_name); }
  if (el.id === 'delClaim') {
    if (!confirm('이 청구를 지울까요?\n올린 사진과 청구서 PDF도 함께 지워지고 되돌릴 수 없어요.\n지운 뒤에는 처음부터 다시 청구하면 돼요.')) return;
    try { await api('delete_claim', { claim_id: S.tripView.claim.id }); } catch (e) { return toast(e.message); }
    dropDraft(S.trip.id); S.view = 'home'; await loadMe(); render(); return toast('청구를 지웠어요. 다시 청구할 수 있어요.');
  }
  if (el.id === 'redo') {   // 다시 제출하다 나갔으면 고치던 내용으로 이어서
    const c = S.tripView.claim, key = `${c.id}|${c.status}|${c.fix_memo || ''}`, d = loadDraft(S.trip.id);
    S.f = d && d.redoOf === key ? d : { ...formFromClaim(S.trip, c), redoOf: key };
    S.view = 'claim'; S.cur = 0; S.editLeg = null; render();
    if (d && d.redoOf === key) toast('고치던 내용을 이어서 보여 드려요');
    return;
  }
  // 처음 설정
  if (el.id === 'newSig') { S.setup.keepSig = false; return render(); }
  if (el.id === 'clearSig') { S.setup.drawn = false; return render(); }
  // 고르기
  if (el.dataset.mealset) { const d = f.days[el.dataset.mealset]; d.meals = Number(el.dataset.n); saveDraft(); return render(); }
  if (el.classList.contains('choice')) {
    const k = el.dataset.k, v = el.dataset.v;
    if (S.view === 'setup') { if (k === 'region') { S.setup.region = v; if ((S.branches.find(b => b.name === S.setup.branch) || {}).region !== v) S.setup.branch = ''; } else if (k === 'branch') S.setup.branch = v; return render(); }
    const m = k.match(/^kmok(\d+)$/), lt = k.match(/^lt:(.+)$/); let m2;
    if (m) { const l = f.legs[+m[1]]; l.kmEdited = v === '달라요'; if (!l.kmEdited && l.kakaoKm != null) { l.km = l.kakaoKm; l.proof = l.proof?.kept ? l.proof : null; } }
    else if (k === 'carroad') {   // 주유로 바꾸면 첫 구간 사진만 화면에 남으므로, 안 보이는 나머지 구간 사진은 정리
      const ci = carIdx(f), cur = f.legs[ci[0]]?.road;
      if (cur && cur !== v && v === '국도' && ci.slice(1).some(i => f.legs[i].receipts.length) && !confirm('주유 증빙으로 바꾸면 둘째 구간부터 올린 하이패스 사진은 지워져요. 바꿀까요?')) return render();
      ci.forEach((i, n) => { if (f.legs[i].road !== v) { f.legs[i].proofWith = null; if (v === '국도' && n > 0) f.legs[i].receipts = []; } f.legs[i].road = v; });
      saveDraft(); return render();
    }
    else if ((m2 = k.match(/^road:(\d+)$/))) { f.legs[+m2[1]].road = v; saveDraft(); return render(); }
    else if ((m2 = k.match(/^bk:(\d+)$/))) { const l = f.legs[+m2[1]]; l.baseKind = v; l.baseAuto = false; if (v === '없음') { l.baseFare = ''; l.baseProof = null; } saveDraft(); return render(); }
    else if ((m2 = k.match(/^trans:(\d+)$/))) {   // 교통편: 첫 구간을 고르면 아직 안 고른 구간도 같게
      const i = +m2[1]; f.legs[i].transport = v;
      const mv = f.legs.filter(moving); if (mv[0] === f.legs[i]) mv.forEach(l => { if (!l.transport) l.transport = v; });
      saveDraft(); render();
      if (v === CAR && $('carReason')) $('carReason').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    else if ((m2 = k.match(/^abprov:(.+)$/))) { f.ab.days[m2[1]].prov = Number(v); saveDraft(); return render(); }
    else if (lt) { const d = f.days[lt[1]]; d.lodgingType = v; if (v === 'none') { d.lodging = ''; d.lodgingReason = ''; d.lodgingReceipts = []; } }
    else f[k] = v;
    saveDraft(); return render();
  }
  if (el.dataset.go) { S.cur = screens().findIndex(s => s.id === el.dataset.go); S.error = ''; render(); return scrollTop(); }
  if (el.id === 'editAcct') { $('acctBox').hidden = !$('acctBox').hidden; return; }
  // 일정 수정
  if (el.dataset.edit != null) { S.editLeg = +el.dataset.edit; return render(); }
  if (el.dataset.done != null) { S.editLeg = null; sortLegs(); saveDraft(); return render(); }
  if (el.dataset.rm != null) { f.legs.splice(+el.dataset.rm, 1); S.editLeg = null; saveDraft(); return render(); }
  if (el.id === 'addFare') { f.ab.fares.push({ date: S.trip.start_date, desc: '', krw: '', receipts: [] }); saveDraft(); return render(); }
  if (el.dataset.afrm != null) { f.ab.fares.splice(+el.dataset.afrm, 1); saveDraft(); return render(); }
  if (el.id === 'addLeg') {
    const last = f.legs[f.legs.length - 1];
    f.legs.push({ date: last ? last.date : S.trip.start_date, origin: last ? last.destination : f.branch, waypoint: '', destination: '', transport: last?.transport || '', km: 0, kakaoKm: null, kmEdited: false, fare: '', etc: '', receipts: [], proof: null, routeErr: '', baseKind: '', baseFare: '', baseProof: null });
    S.editLeg = f.legs.length - 1; return render();
  }
  // 식사
  // 사진 빼기
  if (el.dataset.del) {
    const w = el.dataset.del, i = +el.dataset.i; let m;
    if ((m = w.match(/^rc(\d+)$/))) f.legs[+m[1]].receipts.splice(i, 1);
    else if ((m = w.match(/^proof(\d+)$/))) f.legs[+m[1]].proof = null;
    else if ((m = w.match(/^base(\d+)$/))) f.legs[+m[1]].baseProof = null;
    else if ((m = w.match(/^lr(.+)$/))) f.days[m[1]].lodgingReceipts.splice(i, 1);
    else if ((m = w.match(/^alr(.+)$/))) f.ab.days[m[1]].receipts.splice(i, 1);
    else if ((m = w.match(/^afr(\d+)$/))) f.ab.fares[+m[1]].receipts.splice(i, 1);
    saveDraft(); return render();
  }
});
const sortLegs = () => { S.f.legs = S.f.legs.map((l, i) => [l, i]).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1]).map(x => x[0]); };

$('scr').addEventListener('input', e => {
  const t = e.target, f = S.f, st = S.setup;
  if (S.view === 'act') return actType(t);
  if (S.view === 'login') {
    if (t.id === 'l_emp') S.login.emp = t.value.trim();
    if (t.id === 'l_name') S.login.name = t.value;
    if (t.id === 'l_agree') S.login.agree = t.checked;
    return;
  }
  if (S.view === 'setup') {
    if (t.id.startsWith('s_')) st[t.id.slice(2)] = t.value;
    return refresh();
  }
  if (t.dataset.abl) {
    const x = f.ab.days[t.dataset.abl], pos = v => Number(String(v).replace(/[,$\s]/g, '')) > 0, was = pos(x.lodging);
    x.lodging = t.value; saveDraft();
    if (was === pos(x.lodging)) return refresh();
    render(); const el = document.querySelector(`[data-abl="${t.dataset.abl}"]`); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } return;
  }
  if (t.dataset.af != null) { const x = f.ab.fares[+t.dataset.af]; x[t.dataset.k] = t.dataset.k === 'krw' ? commas(t.value) : t.value; if (t.dataset.k === 'krw') t.value = x.krw; saveDraft(); return t.dataset.k === 'kind' ? render() : refresh(); }
  if (t.id === 'categoryEtc') f.categoryEtc = t.value;
  if (t.id === 'carAll') { const c = carIdx(f); c.slice(1).forEach(i => { f.legs[i].proofWith = t.checked ? c[0] : null; }); saveDraft(); return render(); }
  if (/^share\d+$/.test(t.id)) { const i = +t.id.slice(5); const l = f.legs[i]; l.proofWith = t.checked ? shareSrc(i) : null; saveDraft(); return render(); }
  if (t.id === 'preNight') { f.preNight.on = t.checked; if (t.checked) f.days[preDate()] ??= emptyDay(); saveDraft(); return render(); }
  if (t.id === 'noDouble') { f.noDouble = t.checked; saveDraft(); return refresh(); }
  if (t.id === 'fBranch') { const old = f.branch; f.branch = t.value; f.legs.forEach(l => { if (l.origin === old) l.origin = t.value; if (l.destination === old) l.destination = t.value; }); saveDraft(); return render(); }
  if (t.dataset.lf) { const l = f.legs[+t.dataset.i]; l[t.dataset.lf] = t.value; l.kakaoKm = null; l.baseKey = null; l.routeErr = ''; l.path = null; l.places = null; }
  if (t.dataset.trans != null) {
    const i = +t.dataset.trans; f.legs[i].transport = t.value;
    const mv = f.legs.filter(moving); if (mv[0] === f.legs[i]) mv.forEach(l => { if (!l.transport) l.transport = t.value; });
    saveDraft(); render();
    if (t.value === CAR && $('carReason')) $('carReason').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (t.dataset.lkm != null) { f.legs[+t.dataset.lkm].km = t.value.replace(/[^\d.]/g, ''); }
  if (t.dataset.lfare != null) { t.value = commas(t.value); f.legs[+t.dataset.lfare].fare = t.value; }
  if (t.dataset.letc != null) { t.value = commas(t.value); f.legs[+t.dataset.letc].etc = t.value; }
  if (t.dataset.ubase != null) { t.value = commas(t.value); f.legs[+t.dataset.ubase].userBase = t.value; }
  if (t.dataset.lbase != null) { t.value = commas(t.value); f.legs[+t.dataset.lbase].baseFare = t.value; }
  if (t.id === 'fareReasonDetail') f.fareReasonDetail = t.value;
  if (t.id === 'preNightReason') f.preNight.reason = t.value;
  if (t.dataset.lreason) f.days[t.dataset.lreason].lodgingReason = t.value;
  if (t.dataset.lodg) {
    t.value = commas(t.value); const d = f.days[t.dataset.lodg];
    const cap = LODGING_TYPES[d.lodgingType]?.cap || 0, before = [num(d.lodging) > 0, num(d.lodging) > cap];
    d.lodging = t.value;
    if (before[0] !== num(d.lodging) > 0 || before[1] !== num(d.lodging) > cap) { saveDraft(); render(); const el = document.querySelector(`[data-lodg="${t.dataset.lodg}"]`); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } return; }
  }
  if (['f_bank', 'f_account', 'f_holder'].includes(t.id)) f[t.id.slice(2)] = t.value;
  saveDraft(); refresh();
});
$('scr').addEventListener('change', async e => {
  const t = e.target;
  if (S.view === 'act') {
    if (t.id === 'actOther') {   // 켜면 빈칸에서 새로 넣고, 끄면 내 계좌로 되돌림
      const a = S.a; a.other = t.checked;
      Object.assign(a, t.checked ? { bank: '', account: '', holder: '' } : { bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name });
      actSave(); return render();
    }
    if (t.type === 'file' && t.files?.length) actUpload(t); return;
  }
  if (t.type === 'file' && t.files?.length) {
    const lab = t.closest('.photo'); lab?.classList.add('busy');
    const f = S.f;
    try {
      for (const file of [...t.files].slice(0, 10)) {
        if (t.dataset.proof == null && t.dataset.base == null && photoCount(f) >= RULES.MAX_PHOTOS) { toast(`영수증 사진은 한 청구에 ${RULES.MAX_PHOTOS}장까지 올릴 수 있어요`); break; }
        if (t.dataset.rc != null) f.legs[+t.dataset.rc].receipts.push(await upload(file, '영수증'));
        else if (t.dataset.proof != null) f.legs[+t.dataset.proof].proof = await upload(file, '경로 캡처');
        else if (t.dataset.base != null) f.legs[+t.dataset.base].baseProof = await upload(file, '요금 화면');
        else if (t.dataset.lr) f.days[t.dataset.lr].lodgingReceipts.push(await upload(file, '숙박 영수증'));
        else if (t.dataset.alr) f.ab.days[t.dataset.alr].receipts.push(await upload(file, '숙박 영수증'));
        else if (t.dataset.afr != null) f.ab.fares[+t.dataset.afr].receipts.push(await upload(file, '교통비 영수증'));
      }
      saveDraft();
    } catch (err) { toast(err.message); }
    render();
  }
  if (t.dataset.lkm != null) { const l = S.f.legs[+t.dataset.lkm]; l.km = num(t.value); saveDraft(); render(); }
});
$('scr').addEventListener('keydown', e => {
  if (S.view !== 'login') return;
  if (e.key === 'Enter') { e.preventDefault(); const b = $('toPinLogin') || $('toPin') || $('doAgree'); if (b) b.click(); }
});
// 키보드 숫자로도 PIN 입력
document.addEventListener('keydown', e => {
  if (S.view !== 'login' || !document.querySelector('.keypad') || e.target.tagName === 'INPUT') return;
  if (/^\d$/.test(e.key)) pinKey(e.key); else if (e.key === 'Backspace') pinKey('del');
});

function bindPad() {
  const pad = $('pad'), ctx = pad.getContext('2d'); let on = false;
  const r0 = pad.getBoundingClientRect(); pad.width = r0.width * devicePixelRatio; pad.height = r0.height * devicePixelRatio;
  ctx.scale(devicePixelRatio, devicePixelRatio); ctx.lineWidth = 2.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111';
  const at = e => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  pad.onpointerdown = e => { on = true; pad.setPointerCapture(e.pointerId); const [x, y] = at(e); ctx.beginPath(); ctx.moveTo(x, y); $('padHint').hidden = true; };
  pad.onpointermove = e => { if (!on) return; const [x, y] = at(e); ctx.lineTo(x, y); ctx.stroke(); };
  pad.onpointerup = pad.onpointercancel = () => { if (on) { S.setup.drawn = true; refresh(); } on = false; };
}

// ══ 로그인 ══
function pinKey(k) {
  const L = S.login; if (L.busy) return;
  if (k === 'del') L.pin = L.pin.slice(0, -1); else if (k === 'clr') L.pin = ''; else if (L.pin.length < 6) L.pin += k;
  if (L.pin.length) L.err = '';
  render();
  if (L.pin.length === 6) setTimeout(() => (L.mode === 'login' ? doLogin() : L.mode === 'newpin' ? pinStep1() : doFirst()), 120);
}
const rememberEmp = emp => { try { localStorage.setItem('trip-emp', emp); } catch (_) { /* 무시 */ } };
async function signIn(cred) {
  const { error } = await sb.auth.signInWithPassword({ email: cred.email, password: cred.password });
  if (error) throw new Error('로그인하지 못했어요: ' + error.message);
}
async function doLogin() {
  const L = S.login; L.busy = true; render();
  try { await signIn(await api('login', { emp_no: L.emp, pin: L.pin })); }
  catch (e) { L.busy = false; L.pin = ''; L.err = e.message; return render(); }
  L.busy = false; L.pin = ''; rememberEmp(L.emp);
  await afterLogin();
}
function toNewPin() {
  const L = S.login;
  L.emp = $('l_emp').value.trim(); L.name = $('l_name').value.trim(); L.agree = $('l_agree').checked;
  if (!L.emp || !L.name) { L.err = '사번과 이름을 넣어 주세요.'; return render(); }
  if (!L.agree) { L.err = '개인정보 수집·이용에 동의해야 가입할 수 있어요.'; return render(); }
  Object.assign(L, { mode: 'newpin', pin: '', pin1: '', err: '' }); render();
}
function pinStep1() {
  const L = S.login, p = L.pin;
  if (/^(\d)\1{5}$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p)) { L.pin = ''; L.err = '같은 숫자나 연속된 숫자는 쓸 수 없어요.'; return render(); }
  Object.assign(L, { mode: 'newpin2', pin1: p, pin: '' }); render();
}
async function doFirst() {
  const L = S.login;
  if (L.pin !== L.pin1) { Object.assign(L, { mode: 'newpin', pin: '', pin1: '', err: '두 PIN이 달라요. 처음부터 다시 눌러 주세요.' }); return render(); }
  L.busy = true; render();
  try { await signIn(await api('activate', { emp_no: L.emp, name: L.name, pin: L.pin, agree: true })); }
  catch (e) {
    L.busy = false;
    Object.assign(L, /PIN/.test(e.message) && !/가입|이름/.test(e.message) ? { mode: 'newpin', pin: '', pin1: '', err: e.message } : { mode: 'first', pin: '', pin1: '', err: e.message });
    return render();
  }
  L.busy = false; L.pin = ''; L.pin1 = ''; rememberEmp(L.emp);
  await afterLogin();
}
async function doAgree() {
  const L = S.login;
  if (!$('l_agree').checked) { L.err = '동의해야 계속 쓸 수 있어요.'; return render(); }
  try { await api('agree'); S.me.privacyAgreed = true; } catch (e) { L.err = e.message; return render(); }
  afterLogin();
}
async function loadMe() {
  const r = await api('me');
  S.me = r.me; S.branches = r.branches; S.trips = r.trips; S.acts = undefined; S.tab = readTab();
  if (S.me.hasSignature && !S.me.signatureUrl) {
    const { data } = await sb.storage.from('claims').createSignedUrl(`sign/${S.me.emp_no}/signature.png`, 3600);
    S.me.signatureUrl = data?.signedUrl || '';
  }
}
const profileDone = () => !!(S.me && S.me.branch && S.me.account && S.me.hasSignature);
function startSetup() {
  S.setup = { branch: S.me.branch || '', region: '', bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name, drawn: false, keepSig: true };
  S.view = 'setup'; S.cur = 0; render();
}
async function afterLogin() {
  S.view = 'boot'; render();
  try { if (!S.me) await loadMe(); }
  catch (e) { await sb.auth.signOut(); S.login = { mode: 'login', emp: S.login?.emp || '', name: '', err: e.message, pin: '', empOk: false }; S.view = 'login'; return render(); }
  if (!S.me.privacyAgreed) { S.login = { ...S.login, mode: 'consent', err: '', agree: false }; S.view = 'login'; return render(); }
  if (!S.me.branch || !S.me.account || !S.me.hasSignature) return startSetup();
  S.view = 'home'; render();
}
async function openTrip(id) {
  const t = S.trips.find(x => x.id === id); S.trip = t; S.editLeg = null; S.error = '';
  if (!t.claim) {
    if (t.closed) return toast('마감된 출장이에요.');
    const d = loadDraft(id);
    S.f = d && d.legs ? d : initialForm(t);
    S.view = 'claim'; S.cur = 0; render();
    if (d && d.legs) toast('쓰던 내용을 이어서 해요');
    return;
  }
  S.view = 'trip'; S.tripView = null; render();
  try { S.tripView = await api('claim', { claim_id: t.claim.id }); render(); }
  catch (e) { toast(e.message); S.view = 'home'; render(); }
}

// ── 시작 ──
(async () => {
  let emp = ''; try { emp = localStorage.getItem('trip-emp') || ''; } catch (_) { /* 무시 */ }
  S.login = { mode: 'login', emp, name: '', err: '', pin: '', empOk: !!emp };
  const { data } = await sb.auth.getSession();
  if (data.session) return afterLogin();
  S.view = 'login'; render();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
