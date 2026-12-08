// 출장 여비 청구 — 직원 앱 (한 화면에 한 가지씩)
// 서버: Supabase (로그인·사진 보관·api 함수). 금액은 화면에서 미리 보여 주고, 제출하면 서버가 같은 규칙으로 다시 계산
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { RULES, INNER, INNER_HOURS, CATEGORIES, TRANSPORTS, CAR, NO_FARE, RECEIPT_TRANSPORTS, computeRows, isMove, mealPlan, splitWaypoints } from './rules.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'trip-auth' } });
const FN = SUPABASE_URL + '/functions/v1/api';
const PHOTO_MAX_PX = 1280, PHOTO_Q = 0.8;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => (Math.round(Number(n) || 0)).toLocaleString('ko-KR') + '원';
const num = v => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
const commas = v => { const d = String(v ?? '').replace(/\D/g, ''); return d ? Number(d).toLocaleString('ko-KR') : ''; };
const WD = '일월화수목금토';
const md = d => { const [y, m, dd] = d.split('-').map(Number); return `${m}/${dd}(${WD[new Date(y, m - 1, dd).getDay()]})`; };
const days = (s, e) => { const out = []; for (let d = new Date(s + 'T00:00:00Z'); d <= new Date(e + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
const toast = m => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); };

const T_LABEL = { KTX: ['KTX·기차', '승차권 사진과 금액'], 버스: ['고속·시외버스', '승차권 사진과 금액'], 자차: ['내 차', '유류비 자동 계산 · 사유 1~5 선택'],
  조합차량: ['조합·법인 차량', '운임 없음 · 일비 하루 1만원 감액'], 동승: ['다른 사람 차 동승', '운임 없음'], 도보: ['걸어서', '운임 없음'] };
const tl = t => (T_LABEL[t] || [t])[0];
const CAR_REASONS = [
  '1. 산간오지 도서벽지 등 대중교통수단이 없어 자가용을 이용할 수 밖에 없는 경우',
  '2. 출장경로가 매우 복잡 다양하여 대중교통을 사실상 이용할 수 없는 경우',
  '3. 공무목적상 부득이한 심야시간대 이용 또는 긴급한 사유가 있는 경우',
  '4. 자가용을 이용함으로써 운임이 적게 소요되는 경우',
  '5. 하중이 무거운 수하물을 운송해야 하는 경우',
];

// ── 서버 ──
async function api(action, body = {}) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY,
    ...(data.session ? { Authorization: 'Bearer ' + data.session.access_token } : {}) }, body: JSON.stringify({ action, ...body }) });
  const j = await res.json().catch(() => ({ error: '서버 응답을 읽지 못했습니다. 인터넷 연결을 확인하세요.' }));
  if (!res.ok || j.error) { const e = new Error(j.error || ('서버 오류 ' + res.status)); e.status = res.status; throw e; }
  return j;
}

// 사진: 긴 변 1280px JPEG로 줄여서 내 임시 폴더(tmp/사번/)에 올림
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('사진을 읽지 못했습니다. 다른 사진으로 해 보세요.');
  const k = Math.min(1, PHOTO_MAX_PX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', PHOTO_Q));
}
async function upload(file, label) {
  const blob = await shrink(file);
  const path = `tmp/${S.me.emp_no}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await sb.storage.from('claims').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('사진을 올리지 못했습니다: ' + error.message);
  return { path, name: label, thumb: URL.createObjectURL(blob) };
}

// ── 상태 ──
const S = { me: null, branches: [], trips: [], view: 'boot', trip: null, f: null, cur: 0, busy: false, error: '', setup: null, done: null, routeCache: {} };
const draftKey = id => 'trip-draft:' + S.me.emp_no + ':' + id;
const saveDraft = () => { if (S.trip && S.f) try { localStorage.setItem(draftKey(S.trip.id), JSON.stringify({ ...S.f, savedAt: Date.now() })); } catch (_) { /* 저장 못 해도 진행 */ } };
// 저장된 초안의 사진 미리보기(blob:)는 새로 열면 사라지므로 이름만 보여 줌
const loadDraft = id => {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(id)) || 'null');
    if (!d || !d.legs) return null;
    const clean = p => (p && String(p.thumb).startsWith('blob:') ? { ...p, thumb: '' } : p);
    d.legs.forEach(l => { l.receipts = (l.receipts || []).map(clean); l.proof = clean(l.proof); });
    Object.values(d.days || {}).forEach(x => { x.lodgingReceipts = (x.lodgingReceipts || []).map(clean); });
    return d;
  } catch (_) { return null; }
};
const dropDraft = id => { try { localStorage.removeItem(draftKey(id)); } catch (_) { /* 무시 */ } };

// ── 출장 → 처음 일정 (첫날 소속→출장지, 가운데 날 출장지, 마지막 날 출장지→소속) ──
function initialForm(trip) {
  const br = S.me.branch || '', dest = trip.destination, ds = days(trip.start_date, trip.end_date);
  const plan = mealPlan(trip.trip_meals) || {};
  const leg = (date, origin, destination) => ({ date, origin, waypoint: '', destination, transport: '', km: 0, kakaoKm: null, kmEdited: false, fare: '', etc: '', receipts: [], proof: null, routeErr: '' });
  const legs = ds.length === 1 ? [leg(ds[0], br, dest), leg(ds[0], dest, br)]
    : ds.map((d, i) => i === 0 ? leg(d, br, dest) : i === ds.length - 1 ? leg(d, dest, br) : leg(d, dest, dest));
  const dayInfo = {};
  ds.forEach(d => { const p = Object.prototype.hasOwnProperty.call(plan, d) ? plan[d] : plan['*']; dayInfo[d] = { meals: p ?? 0, plan: p ?? null, mealReason: '', lodging: '', lodgingReceipts: [] }; });
  return { category: '근무지외', categoryEtc: '', innerHours: '', legs, days: dayInfo, fareReason: '', planOk: null,
    branch: br, bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name, keep: [], keptFiles: [] };
}
// 이미 낸 청구 → 고쳐서 다시 내기
function formFromClaim(trip, claim) {
  const f = initialForm(trip);
  const files = claim.claim_files || [];
  f.category = claim.category; f.categoryEtc = claim.category_etc || ''; f.innerHours = claim.inner_hours || '';
  f.branch = claim.branch; f.bank = claim.bank; f.account = claim.account; f.holder = claim.holder; f.planOk = '그대로예요';
  f.fareReason = /^[1-5]\./.test(claim.fare_reason) ? claim.fare_reason : '';
  f.legs = claim.rows.map((r, i) => {
    const pf = files.find(x => x.kind === 'route' && x.row_index === i);
    return { date: r.date, origin: r.origin, waypoint: r.waypoint, destination: r.destination, transport: r.transport, km: r.km, kakaoKm: null,
      kmEdited: !!r.needsProof, fare: r.transport && !NO_FARE.includes(r.transport) && r.transport !== CAR ? commas(r.fare) : '', etc: commas(r.etc),
      receipts: [], proof: pf ? { path: pf.path, name: pf.name, thumb: pf.url, kept: true } : null, routeErr: '' };
  });
  const seen = {};
  claim.rows.forEach(r => { const d = f.days[r.date]; if (!d) return;
    if (!seen[r.date]) { seen[r.date] = true; d.meals = r.meals; if (r.mealChange) d.mealReason = r.mealChange.reason; d.lodging = r.lodging ? commas(r.lodging) : ''; } });
  f.keptFiles = files.filter(x => x.kind === 'receipt').map(x => ({ path: x.path, name: x.name, thumb: x.url, kept: true }));
  f.keep = [...f.keptFiles.map(x => x.path), ...f.legs.filter(l => l.proof).map(l => l.proof.path)];
  return f;
}

// ── 계산 (서버와 같은 rules.js) ──
const moving = l => isMove(l);
function toRows(f) {
  const firstOfDay = {};
  return f.legs.map((l, i) => {
    const first = !firstOfDay[l.date]; firstOfDay[l.date] = true;
    const d = f.days[l.date] || {};
    const mv = moving(l);
    return { no: i + 1, date: l.date, origin: l.origin.trim(), waypoint: l.waypoint, destination: l.destination.trim(), transport: mv ? l.transport : '',
      km: mv ? num(l.km) : 0, fare: num(l.fare), etc: num(l.etc), meals: first ? d.meals : 0, mealReason: first && d.plan != null && d.meals !== d.plan ? d.mealReason : '',
      lodging: first ? num(d.lodging) : 0, needsProof: mv && l.kmEdited };
  });
}
function preview(f) {
  try {
    const inner = f.category === INNER;
    return computeRows(toRows(f), S.trip, { inner, innerLong: f.innerHours === '4시간 이상', fuelRate: S.trip.fuelRate || 307, plan: mealPlan(S.trip.trip_meals), unionCar: false });
  } catch (e) { return { error: e.message }; }
}
const hasCar = f => f.legs.some(l => moving(l) && l.transport === CAR);
const proofNeeded = l => moving(l) && num(l.km) > 0 && (l.kmEdited || (l.kakaoKm != null && Math.abs(l.kakaoKm - num(l.km)) > Math.max(5, l.kakaoKm * 0.1)) || (l.kakaoKm == null && l.transport === CAR));
function fareReasonOf(f) {
  if (hasCar(f)) return f.fareReason;
  const ts = f.legs.filter(moving).map(l => l.transport);
  if (ts.some(t => t === 'KTX' || t === '버스')) return '대중교통 이용';
  if (ts.includes('도보')) return '도보';
  return '해당없음';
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
const ch = (key, items, cls = '', cur) => `<div class="choices ${cls}">${items.map(([v, label, small]) =>
  `<button type="button" class="choice ${cls ? 'c' : ''}" data-k="${esc(key)}" data-v="${esc(v)}" aria-pressed="${cur === v}"><span class="mk"></span><span>${esc(label ?? v)}${small ? `<small>${esc(small)}</small>` : ''}</span></button>`).join('')}</div>`;
const placeList = () => `<datalist id="places">${[S.trip?.destination, ...S.branches.map(b => b.name)].filter(Boolean).map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
const thumbs = (list, where) => list.length ? `<div class="thumbs">${list.map((p, i) => `<div class="thumb">${p.thumb ? `<img src="${esc(p.thumb)}" alt="${esc(p.name)}">` : esc(p.name)}<button type="button" data-del="${where}" data-i="${i}" aria-label="사진 빼기">×</button></div>`).join('')}</div>` : '';
const photoBtn = (label, attr, done) => `<label class="photo ${done ? 'done' : ''}"><b>${done ? '✓ ' : ''}${esc(label)}</b>${done ? '더 올리려면 누르세요' : '찍거나 앨범에서 고르세요'}<input type="file" accept="image/*" hidden ${attr}></label>`;
const sigSrc = () => S.me.signatureUrl || '';

// ══ 처음 설정: 소속 · 계좌 · 서명 ══
function setupScreens() {
  const st = S.setup;
  return [
    { id: 'branch', t: '내 정보', ok: () => !!st.branch,
      body: () => {
        const regions = [...new Set(S.branches.map(b => b.region))];
        const region = st.region || (S.branches.find(b => b.name === st.branch) || {}).region || regions[0];
        const list = S.branches.filter(b => b.region === region);
        const cur = S.branches.find(b => b.name === st.branch);
        return `<h2>근무하는 소속을 골라 주세요</h2><p class="sub">출장 첫날 출발지와 마지막 날 도착지가 돼요. 바뀌면 언제든 고칠 수 있어요.</p>
          <div class="field"><span>지역</span>${ch('region', regions.map(r => [r]), 'three', region)}</div>
          <label class="field"><span>소속</span><select class="in" id="brSel"><option value="">고르세요</option>${list.map(b => `<option ${b.name === st.branch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
          ${cur ? `<div class="card"><span class="k">주소</span><b>${esc(cur.address || '-')}</b></div>` : ''}`;
      } },
    { id: 'account', t: '내 정보', ok: () => st.bank.trim() && /^[\d-]{6,30}$/.test(st.account.trim()) && st.holder.trim(),
      body: () => `<h2>여비를 받을 계좌를 적어 주세요</h2><p class="sub">저장해 두고 다음부터는 확인만 해요.</p>
        <label class="field"><span>은행</span><input class="in" id="s_bank" value="${esc(st.bank)}" autocomplete="off" placeholder="예: 농협"></label>
        <label class="field"><span>계좌번호 (숫자와 - 만)</span><input class="in" id="s_account" inputmode="numeric" value="${esc(st.account)}" placeholder="예: 302-1234-5678-91"></label>
        <label class="field"><span>예금주</span><input class="in" id="s_holder" value="${esc(st.holder)}"></label>` },
    { id: 'sign', t: '내 정보', ok: () => st.drawn || (st.keepSig && S.me.hasSignature),
      body: () => `<h2>서명을 해 주세요</h2><p class="sub">청구서 (서 명) 칸에 들어가요. 한 번 저장하면 계속 써요.</p>
        ${S.me.hasSignature && st.keepSig ? `<div class="savedsig">${sigSrc() ? `<img src="${esc(sigSrc())}" alt="저장된 서명">` : ''}<span>저장된 서명을 써요 <button type="button" class="fix" id="newSig">새로 하기</button></span></div>`
          : `<div class="sig"><canvas id="pad"></canvas><span id="padHint">여기에 손가락으로 서명하세요</span></div><button type="button" class="fix" id="clearSig">지우고 다시</button>`}` },
  ];
}

// ══ 청구 흐름 ══
function claimScreens() {
  const f = S.f;
  const mv = f.legs.map((l, i) => [l, i]).filter(([l]) => moving(l));
  const list = [
    { id: 'cat', t: '구분', ok: () => CATEGORIES.includes(f.category) && (f.category !== INNER || INNER_HOURS.includes(f.innerHours)) && (f.category !== '기타' || f.categoryEtc.trim()),
      body: () => `<h2>어떤 출장이었나요?</h2><p class="sub">${esc(S.trip.name)} · ${esc(S.trip.destination)}</p>
        ${ch('category', [['근무지외', '근무지외', '대부분 이것이에요 (다른 지역 출장)'], ['근무지내', '근무지내', '같은 시·군 안 (식비 없음)'], ['국외', '국외'], ['기타', '기타']], '', f.category)}
        ${f.category === INNER ? `<div class="field"><span>출장 시간</span>${ch('innerHours', INNER_HOURS.map(h => [h]), 'two', f.innerHours)}</div>` : ''}
        ${f.category === '기타' ? `<label class="field"><span>기타 내용</span><input class="in" id="categoryEtc" maxlength="40" value="${esc(f.categoryEtc)}"></label>` : ''}` },
    { id: 'plan', t: '일정', ok: () => f.legs.length > 0 && f.legs.every(l => l.origin.trim() && l.destination.trim()) && S.editLeg == null,
      body: () => `<h2>이 일정대로 다녀오셨나요?</h2><p class="sub">다른 곳을 들렀거나 다르게 다녀왔으면 그 구간을 눌러 고치세요.</p>
        ${placeList()}<div class="legs">${f.legs.map((l, i) => legCard(l, i)).join('')}</div>
        <button type="button" class="btn line sm" id="addLeg">+ 구간 더하기</button>
        <label class="field"><span>소속 (출발지)</span><select class="in" id="fBranch">${S.branches.map(b => `<option ${b.name === f.branch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
        ${f.branch !== S.me.branch ? `<div class="note warn">소속을 ${esc(S.me.branch || '(없음)')}에서 ${esc(f.branch)}(으)로 바꿔요. 담당자 화면에 '소속 변경'으로 보여요.</div>` : ''}` },
    { id: 'trans', t: '교통', ok: () => mv.every(([l]) => TRANSPORTS.includes(l.transport)),
      body: () => `<h2>무엇을 타고 다니셨나요?</h2><p class="sub">구간마다 골라 주세요. 첫 구간을 고르면 나머지도 같게 채워져요.</p>
        ${mv.length ? mv.map(([l, i]) => `<div class="field"><span>${md(l.date)} ${esc(l.origin)} → ${esc(l.destination)}</span>
          <select class="in" data-trans="${i}"><option value="">고르세요</option>${TRANSPORTS.map(t => `<option value="${t}" ${l.transport === t ? 'selected' : ''}>${esc(tl(t))} — ${esc(T_LABEL[t][1])}</option>`).join('')}</select></div>`).join('')
          : '<div class="note ok">이동한 구간이 없어요. 다음으로 넘어가세요.</div>'}` },
    ...mv.map(([l, i]) => ({ id: 'leg' + i, t: '운임·증빙', ok: () => legOk(l), body: () => legScreen(l, i) })),
    { id: 'reason', t: '교통', show: () => hasCar(f), ok: () => /^[1-5]\./.test(f.fareReason),
      body: () => `<h2>내 차를 이용한 사유를 골라 주세요</h2><p class="sub">여비규정은 철도운임이 원칙이라 사유가 필요해요.</p>
        ${ch('fareReason', CAR_REASONS.map(r => [r, r.replace(/ 경우$/, '')]), '', f.fareReason)}` },
    { id: 'meals', t: '식사·숙박', show: () => f.category !== INNER || S.trip.lodging === '개인 부담', ok: () => mealsOk(),
      body: () => mealsScreen() },
    { id: 'review', t: '확인·제출', ok: () => true, body: () => reviewScreen() },
  ];
  return list.filter(s => !s.show || s.show());
}
function legCard(l, i) {
  const edit = S.editLeg === i;
  if (!edit) return `<div class="leg"><div class="hd"><b>${md(l.date)}</b>${moving(l) ? '' : '<span class="chip">이동 없음</span>'}<button type="button" class="fix" data-edit="${i}">고치기</button></div>
    <div class="way">${esc(l.origin || '(출발지)')}${l.waypoint ? ` → <span class="k">${esc(l.waypoint)}</span>` : ''} → ${esc(l.destination || '(도착지)')}</div></div>`;
  const ds = days(S.trip.start_date, S.trip.end_date);
  return `<div class="leg edit"><div class="hd"><b>${i + 1}번째 구간</b><button type="button" class="fix bad" data-rm="${i}">이 구간 빼기</button></div>
    <label class="field"><span>날짜</span><select class="in" data-lf="date" data-i="${i}">${ds.map(d => `<option value="${d}" ${d === l.date ? 'selected' : ''}>${md(d)}</option>`).join('')}</select></label>
    <label class="field"><span>출발지</span><input class="in" list="places" data-lf="origin" data-i="${i}" value="${esc(l.origin)}" placeholder="지사 이름, 주소, 장소 이름"></label>
    <label class="field"><span>들른 곳 (여러 곳이면 쉼표로, 없으면 비워 두세요)</span><input class="in" list="places" data-lf="waypoint" data-i="${i}" value="${esc(l.waypoint)}"></label>
    <label class="field"><span>도착지</span><input class="in" list="places" data-lf="destination" data-i="${i}" value="${esc(l.destination)}"></label>
    <button type="button" class="btn sm" data-done="${i}">이대로</button></div>`;
}
function legOk(l) {
  if (!TRANSPORTS.includes(l.transport)) return false;
  if (l.transport === CAR && !(num(l.km) > 0)) return false;
  if (RECEIPT_TRANSPORTS.includes(l.transport) && l.transport !== CAR && !(num(l.fare) > 0)) return false;
  if ((l.transport === 'KTX' || l.transport === '버스') && !l.receipts.length && !S.f.keptFiles.length) return false;
  if (proofNeeded(l) && !l.proof) return false;
  return true;
}
function legScreen(l, i) {
  const t = l.transport, ticket = t === 'KTX' || t === '버스';
  const kk = l.kakaoKm;
  const head = `<h2>${md(l.date)} ${esc(l.origin)} → ${esc(l.destination)}</h2><p class="sub">${esc(tl(t))}${l.waypoint ? ' · 들른 곳 ' + esc(l.waypoint) : ''}</p>`;
  const route = l.routeErr ? `<div class="note bad">길찾기를 못 했어요: ${esc(l.routeErr)}<br>출발지·도착지를 정확한 주소나 장소 이름으로 고치거나, 실제 거리를 적고 경로 캡처를 올려 주세요.</div>`
    : kk == null ? `<div class="note">길찾기 중…</div>` : (l.path && l.path.length > 1 ? `<div class="lmap" id="lmap" role="img" aria-label="길찾기 경로 지도"></div>` : '') + `<div class="card"><span class="k">카카오 길찾기 (추천 경로)</span><span><span class="km">${kk}km</span>${t === CAR ? ' · 유류비 ' + won(Math.round(num(l.km) * (S.trip.fuelRate || 307))) : ''}</span></div>`;
  const kmBox = `${ch('kmok' + i, [['맞아요', '길찾기 거리가 맞아요'], ['달라요', '다르게 갔어요', '실제 거리와 길찾기(네비) 캡처를 받아요']], '', l.routeErr || l.kmEdited ? '달라요' : '맞아요')}
    ${l.routeErr || l.kmEdited ? `<label class="field"><span>실제 이동거리 (km)</span><input class="in r" data-lkm="${i}" inputmode="decimal" value="${esc(l.km || '')}"></label>` : ''}`;
  const proof = proofNeeded(l) ? `<div class="field"><span>경로 증빙 (네비·지도 캡처) — 청구서에 이 사진이 들어가요</span>
      ${l.proof ? thumbs([l.proof], 'proof' + i) : photoBtn('경로 캡처 올리기', `data-proof="${i}"`, false)}</div>` : '';
  const receipts = RECEIPT_TRANSPORTS.includes(t) ? `<div class="field"><span>${ticket ? '승차권·영수증 사진' : '주유·통행료 영수증 사진'}${ticket ? '' : ' (청구 전체에서 1장 이상)'}</span>
      ${thumbs(l.receipts, 'rc' + i)}${photoBtn(ticket ? '승차권 사진 올리기' : '영수증 올리기', `data-rc="${i}"`, l.receipts.length > 0)}
      ${S.f.keptFiles.length && !l.receipts.length ? '<span class="k">앞서 낸 영수증도 그대로 제출돼요.</span>' : ''}</div>` : '';
  const fare = ticket ? `<label class="field"><span>운임 (원)</span><input class="in r" data-lfare="${i}" inputmode="numeric" placeholder="예: 31,200" value="${esc(l.fare)}"></label>` : '';
  const etc = t === CAR ? `<label class="field"><span>통행료·주차비 (원, 없으면 비워 두세요)</span><input class="in r" data-letc="${i}" inputmode="numeric" value="${esc(l.etc)}"></label>` : '';
  return head + route + kmBox + proof + fare + receipts + etc +
    (NO_FARE.includes(t) ? `<div class="note ok">${esc(tl(t))}는 운임이 없어요. 거리는 일비 계산(300km 넘으면 3만원)에만 쓰여요.</div>` : '');
}
function mealsOk() {
  const f = S.f;
  if (f.category !== INNER) for (const [, d] of Object.entries(f.days)) if (d.plan != null && d.meals !== d.plan && !d.mealReason.trim()) return false;
  if (S.trip.lodging === '개인 부담') {
    const nights = Object.values(f.days).filter(d => num(d.lodging) > 0);
    if (nights.length && !nights.every(d => d.lodgingReceipts.length || f.keptFiles.length)) return false;
  }
  return true;
}
function mealsScreen() {
  const f = S.f, inner = f.category === INNER, ds = days(S.trip.start_date, S.trip.end_date), legDays = new Set(f.legs.map(l => l.date));
  const lodging = S.trip.lodging;
  return `<h2>${inner ? '숙박비를 적어 주세요' : '식사는 정해진 대로 했나요?'}</h2>
    <p class="sub">${inner ? '' : '담당자가 정한 끼니가 들어가 있어요. 다르면 바꾸고 사유를 적어 주세요. 1끼 8,400원, 하루 25,000원까지.'}
    ${lodging === '조합 제공' ? ' 숙박은 조합이 제공해서 숙박비는 없어요.' : lodging === '없음' ? '' : ' 숙박비는 개인이 낸 금액과 영수증을 넣어 주세요.'}</p>
    ${ds.filter(d => legDays.has(d)).map(d => { const x = f.days[d]; const changed = x.plan != null && x.meals !== x.plan;
      return `<div class="day"><b>${md(d)}</b>
        ${inner ? '' : `<div class="stepper"><span class="k" style="min-width:52px">식사</span><button type="button" data-meal="${d}" data-dv="-1" aria-label="한 끼 빼기">−</button><output>${x.meals}끼</output><button type="button" data-meal="${d}" data-dv="1" aria-label="한 끼 더하기">+</button>
          ${x.plan != null ? `<span class="chip ${changed ? 'warn' : 'ok'}">정한 끼니 ${x.plan}끼</span>` : ''}</div>
          ${changed ? `<label class="field"><span>바꾼 사유 (담당자가 봐요)</span><input class="in" data-mr="${d}" value="${esc(x.mealReason)}" placeholder="예: 점심 제공 안 됨"></label>` : ''}`}
        ${lodging === '개인 부담' && d !== S.trip.end_date ? `<label class="field"><span>숙박비 (원)</span><input class="in r" data-lodg="${d}" inputmode="numeric" value="${esc(x.lodging)}" placeholder="없으면 비워 두세요"></label>
          ${num(x.lodging) > 0 ? `${thumbs(x.lodgingReceipts, 'lr' + d)}${photoBtn('숙박 영수증 올리기', `data-lr="${d}"`, x.lodgingReceipts.length > 0)}` : ''}` : ''}
      </div>`; }).join('')}`;
}
const photoCount = f => f.legs.reduce((a, l) => a + l.receipts.length, 0) + Object.values(f.days).reduce((a, d) => a + d.lodgingReceipts.length, 0) + f.keptFiles.length;
const needReceipt = f => f.legs.some(l => moving(l) && RECEIPT_TRANSPORTS.includes(l.transport));
function reviewScreen() {
  const f = S.f, p = preview(f);
  if (p.error) return `<h2>고칠 곳이 있어요</h2><div class="note bad">${esc(p.error)}</div>`;
  const t = p.totals, inner = f.category === INNER;
  const photos = photoCount(f), needRc = needReceipt(f);
  return `<h2>이대로 제출할까요?</h2>
    <div class="scroll"><table class="mini"><tr><th>일자</th><th>구간</th><th>교통</th><th class="n">km</th><th class="n">운임</th></tr>
      ${p.rows.map(r => `<tr><td>${md(r.date)}</td><td>${esc(r.origin)}${r.waypoint ? ' → ' + esc(r.waypoint) : ''} → ${esc(r.destination)}</td><td>${esc(r.transport ? tl(r.transport) : '-')}</td><td class="n">${r.km || ''}</td><td class="n">${r.fare ? r.fare.toLocaleString('ko-KR') : ''}</td></tr>`).join('')}
    </table></div>
    <div class="sum">
      <div class="l"><span>구분</span><b>${esc(f.category)}${inner ? ' · ' + esc(f.innerHours) : ''}</b><button type="button" class="fix" data-go="cat">고치기</button></div>
      <div class="l"><span>이동거리</span><b>${t.km}km</b></div>
      <div class="l"><span>운임</span><b>${won(t.fare)}</b><button type="button" class="fix" data-go="trans">고치기</button></div>
      <div class="l"><span>일비</span><b>${won(t.daily)}${p.unionCar ? ' (조합·법인 차량 감액)' : ''}</b></div>
      ${inner ? '' : `<div class="l"><span>식비</span><b>${won(t.meal)}</b><button type="button" class="fix" data-go="meals">고치기</button></div>`}
      <div class="l"><span>숙박비</span><b>${S.trip.lodging === '조합 제공' ? '조합 제공 ' : ''}${won(t.lodging)}</b></div>
      ${t.etc ? `<div class="l"><span>기타(통행료 등)</span><b>${won(t.etc)}</b></div>` : ''}
      <div class="l"><span>운임청구사유</span><b style="font-size:13.5px">${esc(fareReasonOf(f) || '-')}</b></div>
      <div class="l"><span>증빙 사진</span><b>영수증 ${photos}장 · 경로 ${f.legs.filter(l => l.proof).length}장</b></div>
    </div>
    <div class="total"><span>총 청구금액</span><strong>${won(t.total)}</strong></div>
    ${needRc && !photos ? '<div class="note bad">KTX·버스·내 차 구간이 있어서 영수증이 1장 이상 필요해요.</div>' : ''}
    <div class="sum">
      <div class="l"><span>소속</span><b>${esc(f.branch)}</b><button type="button" class="fix" data-go="plan">고치기</button></div>
      <div class="l"><span>받을 계좌</span><b>${esc(f.bank)} ${esc(f.account)} (${esc(f.holder)})</b><button type="button" class="fix" id="editAcct">고치기</button></div>
    </div>
    <div id="acctBox" hidden class="card">
      <label class="field"><span>은행</span><input class="in" id="f_bank" value="${esc(f.bank)}"></label>
      <label class="field"><span>계좌번호</span><input class="in" id="f_account" inputmode="numeric" value="${esc(f.account)}"></label>
      <label class="field"><span>예금주</span><input class="in" id="f_holder" value="${esc(f.holder)}"></label></div>
    <div class="savedsig">${sigSrc() ? `<img src="${esc(sigSrc())}" alt="서명">` : ''}<span>저장된 서명으로 서명해요</span></div>
    ${S.error ? `<div class="note bad" role="alert">${esc(S.error)}</div>` : ''}
    <p class="sub">제출하면 [별지 서식 제1호] 청구서 PDF가 만들어져 담당자에게 가요.</p>`;
}

// ══ 홈 · 로그인 · 완료 ══
function homeHtml() {
  const due = t => { const dl = t.deadline || addDays(t.end_date, 7); const n = Math.ceil((new Date(dl) - new Date(today())) / 864e5); return n < 0 ? '마감일 지남' : n === 0 ? '오늘 마감' : `마감 D-${n}`; };
  const badge = t => { const c = t.claim;
    if (t.closed) return '<span class="badge b-mute">마감</span>';
    if (!c) return `<span class="badge b-due">미제출 · ${due(t)}</span>`;
    return { '제출': '<span class="badge b-mute">제출 · 확인 중</span>', '보완요청': '<span class="badge b-bad">보완요청</span>', '확인완료': '<span class="badge b-ok">확인완료</span>', '마감': '<span class="badge b-ok">마감</span>' }[c.status] || ''; };
  return `<h2>${esc(S.me.name)} 님, ${S.trips.some(t => !t.claim && !t.closed) ? '청구할 출장이 있어요' : '출장 목록이에요'}</h2>
    ${S.trips.length ? S.trips.map(t => `<button type="button" class="trip" data-trip="${t.id}"><span class="r"><b>${esc(t.purpose)}</b>${badge(t)}</span>
      <span class="k">${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''} · ${esc(t.destination)} · 숙박 ${esc(t.lodging)}${t.claim ? ' · ' + won(t.claim.totals?.total) : ''}</span>
      ${t.claim?.status === '보완요청' ? `<span class="note bad">보완요청: ${esc(t.claim.fix_memo)}</span>` : ''}</button>`).join('')
      : '<div class="note">아직 대상자로 들어간 출장이 없어요. 출장이 만들어지면 여기에 보여요.</div>'}
    <p class="sub" style="margin-top:6px">${esc(S.me.branch || '소속 없음')} · ${esc(S.me.bank || '')} ${esc((S.me.account || '').slice(0, 6))}… <button type="button" class="fix" id="editMe">내 정보 고치기</button></p>
    ${S.me.is_admin ? '<a class="btn line" href="../admin/">담당자 화면</a>' : ''}
    <button type="button" class="fix" id="logout" style="align-self:center">로그아웃</button>`;
}
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

function tripHtml(t, view) {
  const c = view.claim;
  return `<h2>${esc(t.purpose)}</h2><p class="sub">${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''} · ${esc(t.destination)}</p>
    <div class="sum"><div class="l"><span>상태</span><b>${esc(c.status)}</b></div><div class="l"><span>청구금액</span><b>${won(c.totals.total)}</b></div>
      <div class="l"><span>제출</span><b>${new Date(c.submitted_at).toLocaleString('ko-KR')}</b></div></div>
    ${c.status === '보완요청' ? `<div class="note bad"><b>보완요청</b><br>${esc(c.fix_memo)}</div>` : ''}
    ${view.pdf ? `<a class="btn line" href="${esc(view.pdf)}" target="_blank" rel="noopener">청구서 PDF 보기</a>` : ''}
    ${['제출', '보완요청'].includes(c.status) && !t.closed ? '<button type="button" class="btn" id="redo">고쳐서 다시 내기</button>' : '<div class="note ok">확인이 끝났어요. 고칠 게 있으면 담당자에게 말해 주세요.</div>'}`;
}

function loginHtml() {
  const L = S.login;
  if (L.mode === 'first') return `<h2>처음 오셨네요</h2><p class="sub">사번과 이름을 확인하고 숫자 6자리 PIN을 정해요. 다음부터는 사번과 PIN으로 들어와요.</p>
    <label class="field"><span>사번</span><input class="in" id="l_emp" inputmode="numeric" autocomplete="username" value="${esc(L.emp)}"></label>
    <label class="field"><span>이름</span><input class="in" id="l_name" value="${esc(L.name)}"></label>
    <label class="field"><span>새 PIN (숫자 6자리)</span><input class="in pin" id="l_pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
    <label class="field"><span>PIN 한 번 더</span><input class="in pin" id="l_pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
    ${L.err ? `<div class="note bad" role="alert">${esc(L.err)}</div>` : ''}
    <button type="button" class="btn" id="doFirst">PIN 정하고 들어가기</button>
    <button type="button" class="fix" id="toLogin" style="align-self:center">이미 PIN이 있어요</button>`;
  return `<h2>출장 여비 청구</h2><p class="sub">한국승강기안전공단노동조합</p>
    <label class="field"><span>사번</span><input class="in" id="l_emp" inputmode="numeric" autocomplete="username" value="${esc(L.emp)}"></label>
    <label class="field"><span>PIN (숫자 6자리)</span><input class="in pin" id="l_pin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></label>
    ${L.err ? `<div class="note bad" role="alert">${esc(L.err)}</div>` : ''}
    <button type="button" class="btn" id="doLogin">들어가기</button>
    <button type="button" class="btn ghost" id="toFirst">처음 왔어요 (PIN 정하기)</button>
    <p class="hint">PIN을 잊었으면 담당자에게 PIN 초기화를 요청하세요.</p>`;
}

// ══ 그리기 ══
function screens() { return S.view === 'setup' ? setupScreens() : S.view === 'claim' ? claimScreens() : []; }
function render() {
  const flow = screens();
  $('foot').hidden = !flow.length; $('barW').hidden = !flow.length;
  $('back').disabled = S.view === 'login' || S.view === 'home' || S.view === 'boot';
  $('cnt').textContent = '';
  if (S.view === 'boot') { $('scr').innerHTML = '<div class="spin" role="status" aria-label="불러오는 중"></div>'; $('ttl').textContent = '출장 여비 청구'; return; }
  if (S.view === 'login') { $('ttl').textContent = '로그인'; $('scr').innerHTML = loginHtml(); return; }
  if (S.view === 'home') { $('ttl').textContent = '내 출장'; $('scr').innerHTML = homeHtml(); return; }
  if (S.view === 'trip') { $('ttl').textContent = '청구 내용'; $('scr').innerHTML = S.tripView ? tripHtml(S.trip, S.tripView) : '<div class="spin"></div>'; return; }
  if (S.view === 'done') {
    $('ttl').textContent = '완료';
    $('scr').innerHTML = `<div class="doneBox"><div class="okc">✓</div><h2>제출했어요</h2><p class="sub">총 ${won(S.done.totals.total)}<br>담당자가 확인해요. 보완요청이 오면 출장 목록에 메모가 보여요.</p>
      <a class="btn line" href="${esc(S.done.pdf)}" target="_blank" rel="noopener">청구서 PDF 보기</a><button type="button" class="btn ghost" id="home">출장 목록으로</button></div>`;
    return;
  }
  S.cur = Math.max(0, Math.min(S.cur, flow.length - 1));
  const s = flow[S.cur];
  $('ttl').textContent = s.t;
  $('cnt').textContent = `${S.cur + 1} / ${flow.length}`;
  $('bar').style.width = ((S.cur + 1) / flow.length * 100) + '%';
  $('back').disabled = false;
  $('scr').innerHTML = s.body();
  $('next').textContent = s.id === 'review' ? (S.busy ? '제출하는 중…' : '제출하기') : s.id === 'sign' ? '저장하기' : '다음';
  refresh();
  if ($('pad')) bindPad();
  if ($('lmap') && S.view === 'claim') { const m = s.id.match(/^leg(\d+)$/); if (m) drawMap($('lmap'), S.f.legs[+m[1]].path); }
}
function refresh() {
  const flow = screens(); if (!flow.length) return;
  const s = flow[S.cur]; let ok = !!s.ok();
  if (s.id === 'review') { const p = preview(S.f); ok = !p.error && !S.busy && !(needReceipt(S.f) && !photoCount(S.f)); }
  $('next').disabled = !ok || S.busy;
  $('hint').className = 'hint';
  $('hint').textContent = ok ? '' : s.id === 'plan' && S.editLeg != null ? '고치던 구간에서 [이대로]를 누르세요' : '위 내용을 채우면 [다음]을 누를 수 있어요';
}
const scrollTop = () => window.scrollTo({ top: 0 });

// ══ 움직이기 ══
async function next() {
  const flow = screens(), s = flow[S.cur];
  if (S.view === 'setup' && s.id === 'sign') return saveSetup();
  if (S.view === 'claim' && s.id === 'review') return submit();
  if (S.view === 'claim' && s.id === 'trans') {   // 길찾기는 교통을 고른 뒤 한 번에
    S.cur++; render(); scrollTop();
    await Promise.all(S.f.legs.filter(moving).map(findRoute)); saveDraft(); render(); return;
  }
  S.cur++; saveDraft(); render(); scrollTop();
}
function back() {
  if (S.view === 'trip') { S.view = 'home'; return render(); }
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
  try {
    const rows = toRows(f);
    const receipts = [
      ...f.legs.flatMap((l, i) => l.receipts.map((r, k) => ({ path: r.path, name: `${i + 1}구간 ${tl(l.transport)} ${l.transport === 'KTX' || l.transport === '버스' ? '승차권' : '영수증'}${l.receipts.length > 1 ? ' ' + (k + 1) : ''} (${md(l.date)})` }))),
      ...Object.entries(f.days).flatMap(([d, x]) => x.lodgingReceipts.map((r, k) => ({ path: r.path, name: `숙박 영수증 ${md(d)}${k ? ' ' + (k + 1) : ''}` }))),
    ].filter(r => !String(r.path).startsWith(S.trip.id));
    const proofs = f.legs.map((l, i) => l.proof && !l.proof.kept ? { row: i, path: l.proof.path, name: `${i + 1}구간 경로 캡처` } : null).filter(Boolean);
    const keep = [...f.keptFiles.map(x => x.path), ...f.legs.filter(l => l.proof?.kept).map(l => l.proof.path)];
    const r = await api('submit', { trip_id: S.trip.id, category: f.category, categoryEtc: f.categoryEtc, innerHours: f.innerHours,
      fareReason: fareReasonOf(f), branch: f.branch, bank: f.bank, account: f.account, holder: f.holder, rows, receipts, proofs, keep });
    dropDraft(S.trip.id);
    S.done = r; S.view = 'done';
  } catch (e) { S.error = e.message; }
  S.busy = false; render(); scrollTop();
}

// ══ 화면 안 눌림 ══
$('next').onclick = () => next();
$('back').onclick = () => back();
$('scr').addEventListener('click', async e => {
  const el = e.target.closest('button, [data-trip]'); if (!el) return;
  const f = S.f;
  // 로그인
  if (el.id === 'toFirst') { S.login.mode = 'first'; S.login.err = ''; return render(); }
  if (el.id === 'toLogin') { S.login.mode = 'login'; S.login.err = ''; return render(); }
  if (el.id === 'doLogin') return doLogin();
  if (el.id === 'doFirst') return doFirst();
  if (el.id === 'logout') { await sb.auth.signOut(); S.me = null; S.login = { mode: 'login', emp: '', name: '', err: '' }; S.view = 'login'; return render(); }
  if (el.id === 'editMe') return startSetup();
  if (el.id === 'home') { S.view = 'home'; await loadMe(); return render(); }
  if (el.dataset.trip) return openTrip(el.dataset.trip);
  if (el.id === 'redo') { S.f = formFromClaim(S.trip, S.tripView.claim); S.view = 'claim'; S.cur = 0; S.editLeg = null; render(); return; }
  // 처음 설정
  if (el.id === 'newSig') { S.setup.keepSig = false; return render(); }
  if (el.id === 'clearSig') { S.setup.drawn = false; return render(); }
  // 고르기
  if (el.classList.contains('choice')) {
    const k = el.dataset.k, v = el.dataset.v;
    if (S.view === 'setup') { if (k === 'region') { S.setup.region = v; S.setup.branch = ''; } return render(); }
    const m = k.match(/^kmok(\d+)$/);
    if (m) { const l = f.legs[+m[1]]; l.kmEdited = v === '달라요'; if (!l.kmEdited && l.kakaoKm != null) { l.km = l.kakaoKm; l.proof = l.proof?.kept ? l.proof : null; } }
    else f[k] = v;
    saveDraft(); return render();
  }
  if (el.dataset.go) { S.cur = screens().findIndex(s => s.id === el.dataset.go); S.error = ''; render(); return scrollTop(); }
  if (el.id === 'editAcct') { $('acctBox').hidden = !$('acctBox').hidden; return; }
  // 일정 고치기
  if (el.dataset.edit != null) { S.editLeg = +el.dataset.edit; return render(); }
  if (el.dataset.done != null) { S.editLeg = null; sortLegs(); saveDraft(); return render(); }
  if (el.dataset.rm != null) { f.legs.splice(+el.dataset.rm, 1); S.editLeg = null; saveDraft(); return render(); }
  if (el.id === 'addLeg') {
    const last = f.legs[f.legs.length - 1];
    f.legs.push({ date: last ? last.date : S.trip.start_date, origin: last ? last.destination : f.branch, waypoint: '', destination: '', transport: last?.transport || '', km: 0, kakaoKm: null, kmEdited: false, fare: '', etc: '', receipts: [], proof: null, routeErr: '' });
    S.editLeg = f.legs.length - 1; return render();
  }
  // 식사
  if (el.dataset.meal) { const d = f.days[el.dataset.meal]; d.meals = Math.max(0, Math.min(RULES.MAX_MEALS, d.meals + Number(el.dataset.dv))); saveDraft(); return render(); }
  // 사진 빼기
  if (el.dataset.del) {
    const w = el.dataset.del, i = +el.dataset.i; let m;
    if ((m = w.match(/^rc(\d+)$/))) f.legs[+m[1]].receipts.splice(i, 1);
    else if ((m = w.match(/^proof(\d+)$/))) f.legs[+m[1]].proof = null;
    else if ((m = w.match(/^lr(.+)$/))) f.days[m[1]].lodgingReceipts.splice(i, 1);
    saveDraft(); return render();
  }
});
const sortLegs = () => { S.f.legs = S.f.legs.map((l, i) => [l, i]).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1]).map(x => x[0]); };

$('scr').addEventListener('input', e => {
  const t = e.target, f = S.f, st = S.setup;
  if (S.view === 'login') return;
  if (S.view === 'setup') {
    if (t.id === 'brSel') st.branch = t.value;
    if (t.id.startsWith('s_')) st[t.id.slice(2)] = t.value;
    return refresh();
  }
  if (t.id === 'categoryEtc') f.categoryEtc = t.value;
  if (t.id === 'fBranch') { const old = f.branch; f.branch = t.value; f.legs.forEach(l => { if (l.origin === old) l.origin = t.value; if (l.destination === old) l.destination = t.value; }); saveDraft(); return render(); }
  if (t.dataset.lf) { const l = f.legs[+t.dataset.i]; l[t.dataset.lf] = t.value; l.kakaoKm = null; l.routeErr = ''; l.path = null; }
  if (t.dataset.trans != null) {
    const i = +t.dataset.trans; f.legs[i].transport = t.value;
    const mv = f.legs.filter(moving); if (mv[0] === f.legs[i]) mv.forEach(l => { if (!l.transport) l.transport = t.value; });
    saveDraft(); return render();
  }
  if (t.dataset.lkm != null) { f.legs[+t.dataset.lkm].km = t.value.replace(/[^\d.]/g, ''); }
  if (t.dataset.lfare != null) { t.value = commas(t.value); f.legs[+t.dataset.lfare].fare = t.value; }
  if (t.dataset.letc != null) { t.value = commas(t.value); f.legs[+t.dataset.letc].etc = t.value; }
  if (t.dataset.mr) f.days[t.dataset.mr].mealReason = t.value;
  if (t.dataset.lodg) { t.value = commas(t.value); const d = f.days[t.dataset.lodg], had = num(d.lodging) > 0; d.lodging = t.value; if (had !== num(d.lodging) > 0) { saveDraft(); return render(); } }
  if (['f_bank', 'f_account', 'f_holder'].includes(t.id)) f[t.id.slice(2)] = t.value;
  saveDraft(); refresh();
});
$('scr').addEventListener('change', async e => {
  const t = e.target;
  if (t.type === 'file' && t.files?.length) {
    const lab = t.closest('.photo'); lab?.classList.add('busy');
    const f = S.f;
    try {
      for (const file of [...t.files]) {
        if (t.dataset.rc != null) f.legs[+t.dataset.rc].receipts.push(await upload(file, '영수증'));
        else if (t.dataset.proof != null) f.legs[+t.dataset.proof].proof = await upload(file, '경로 캡처');
        else if (t.dataset.lr) f.days[t.dataset.lr].lodgingReceipts.push(await upload(file, '숙박 영수증'));
      }
      saveDraft();
    } catch (err) { toast(err.message); }
    render();
  }
  if (t.dataset.lkm != null) { const l = S.f.legs[+t.dataset.lkm]; l.km = num(t.value); saveDraft(); render(); }
  if (t.id === 'brSel') render();
});
$('scr').addEventListener('keydown', e => { if (e.key === 'Enter' && S.view === 'login') { e.preventDefault(); (S.login.mode === 'first' ? doFirst : doLogin)(); } });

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
async function doLogin() {
  const L = S.login; L.emp = $('l_emp').value.trim(); const pin = $('l_pin').value.trim();
  if (!L.emp || !/^\d{6}$/.test(pin)) { L.err = '사번과 숫자 6자리 PIN을 넣어 주세요.'; return render(); }
  const { error } = await sb.auth.signInWithPassword({ email: L.emp + '@trip.local', password: pin });
  if (error) { L.err = /Invalid login/.test(error.message) ? '사번이나 PIN이 맞지 않아요. 처음이면 [처음 왔어요]를 누르세요.' : '로그인하지 못했어요: ' + error.message; return render(); }
  try { localStorage.setItem('trip-emp', L.emp); } catch (_) { /* 무시 */ }
  await afterLogin();
}
async function doFirst() {
  const L = S.login; L.emp = $('l_emp').value.trim(); L.name = $('l_name').value.trim();
  const pin = $('l_pin').value.trim(), pin2 = $('l_pin2').value.trim();
  if (!L.emp || !L.name) { L.err = '사번과 이름을 넣어 주세요.'; return render(); }
  if (!/^\d{6}$/.test(pin)) { L.err = 'PIN은 숫자 6자리예요.'; return render(); }
  if (pin !== pin2) { L.err = '두 PIN이 달라요. 다시 넣어 주세요.'; return render(); }
  try { await api('activate', { emp_no: L.emp, name: L.name, pin }); }
  catch (e) { L.err = e.message; return render(); }
  const { error } = await sb.auth.signInWithPassword({ email: L.emp + '@trip.local', password: pin });
  if (error) { L.err = '로그인하지 못했어요: ' + error.message; return render(); }
  try { localStorage.setItem('trip-emp', L.emp); } catch (_) { /* 무시 */ }
  await afterLogin();
}
async function loadMe() {
  const r = await api('me');
  S.me = r.me; S.branches = r.branches; S.trips = r.trips;
  if (S.me.hasSignature && !S.me.signatureUrl) {
    const { data } = await sb.storage.from('claims').createSignedUrl(`sign/${S.me.emp_no}/signature.png`, 3600);
    S.me.signatureUrl = data?.signedUrl || '';
  }
}
function startSetup() {
  S.setup = { branch: S.me.branch || '', region: '', bank: S.me.bank || '', account: S.me.account || '', holder: S.me.holder || S.me.name, drawn: false, keepSig: true };
  S.view = 'setup'; S.cur = 0; render();
}
async function afterLogin() {
  S.view = 'boot'; render();
  try { await loadMe(); }
  catch (e) { await sb.auth.signOut(); S.login = { mode: 'login', emp: '', name: '', err: e.message }; S.view = 'login'; return render(); }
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
  S.login = { mode: 'login', emp, name: '', err: '' };
  const { data } = await sb.auth.getSession();
  if (data.session) return afterLogin();
  S.view = 'login'; render();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
