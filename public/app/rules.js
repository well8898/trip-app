// 여비 계산 규칙 — 서버가 화면에서 온 값을 믿지 않고 여기서 다시 계산 (Apps Script validateRows_ 와 같은 기준)

export const RULES = {
  DAILY_BASE: 25000,            // 일비 (1일)
  DAILY_LONG_EXTRA: 5000,       // 왕복 출장거리 DAILY_LONG_KM 이상이면 출장한 날마다 일비 5천원 추가 (여비규정 별표1 비고11)
  DAILY_LONG_KM: 300,
  INNER_DAILY_LONG: 30000,      // 근무지내 4시간 이상
  INNER_DAILY_SHORT: 20000,     // 근무지내 4시간 미만
  UNION_CAR_DAILY_CUT: 10000,   // 조합차량·법인차량 이용 시 1일 일비 감액
  MEAL_PRICE: 8400,             // 식비 1끼
  MEAL_DAY_MAX: 25000,          // 하루 식비 상한
  MAX_MEALS: 3,
  MAX_ROWS: 31,
  MAX_WAYPOINTS: 5,
  MAX_PHOTOS: 30,               // 한 청구에 올릴 수 있는 영수증 사진 (경로 증빙은 구간마다 1장 따로)
  INNER_NONE_KM: 2,             // 근무지내 왕복 2km 이내는 여비 없음 (여비규정 제8조⑧)
  INNER_KM: 12,                 // 다른 시·군이라도 12km 미만이면 근무지내 (여비규정 제3조②)
  DEADLINE_DAYS: 14,            // 출장 끝난 다음 날부터 2주 안에 정산 (여비규정 제6조②)
  LODGING_PEAK: 0.3,            // 성수기 등 부득이하면 상한의 30%까지 추가 (제8조⑥)
};
// 숙박비 상한 (별표1) — 규정 금액(base)은 부가세 별도로 보고 부가세 10%를 더한 금액(cap)까지 지급
export const LODGING_VAT = 0.1;
export const LODGING_TYPES = {
  서울: { label: '서울', base: 100000, cap: 110000 },
  광역: { label: '광역시·제주·강원·세종', base: 80000, cap: 88000 },
  기타: { label: '그 밖의 지역', base: 70000, cap: 77000 },
};
const METRO = ['부산', '대구', '인천', '광주', '대전', '울산', '세종', '제주', '강원'];
const SIDO = { 서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주', 대전광역시: '대전', 울산광역시: '울산',
  세종특별자치시: '세종', 제주특별자치도: '제주', 강원특별자치도: '강원', 강원도: '강원', 경기도: '경기', 충청북도: '충북', 충청남도: '충남',
  전라북도: '전북', 전북특별자치도: '전북', 전라남도: '전남', 경상북도: '경북', 경상남도: '경남' };
const BIG_CITY = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종'];
// 주소 → 시·군 ('대전', '경남 진주시', '경기 수원시') — 광역시는 구가 달라도 같은 시
export function siGun(address) {
  const t = String(address || '').replace(/^\s*\(\d{5}\)\s*/, '').trim().split(/\s+/);
  if (!t[0]) return '';
  const sido = SIDO[t[0]] || t[0];
  if (BIG_CITY.includes(sido)) return sido;
  const sg = (t[1] || '').match(/^(.+?[시군])/);
  return sg ? sido + ' ' + sg[1] : '';
}
// 주소 → 숙박비 상한 구분
export function lodgingTypeOf(address) {
  const sido = SIDO[String(address || '').trim().split(/\s+/)[0]] || String(address || '').trim().split(/\s+/)[0];
  return sido === '서울' ? '서울' : METRO.includes(sido) ? '광역' : sido ? '기타' : '';
}
export const CATEGORIES = ['근무지내', '근무지외', '국외', '기타'];   // 청구서 칸 (국외는 담당자가 국외로 만든 출장에서만)
export const APP_CATEGORIES = ['근무지외', '근무지내', '기타'];
export const INNER = '근무지내';
export const INNER_HOURS = ['4시간 이상', '4시간 미만'];
// 교통편 (청구서 교통편 칸에 그대로 적힘)
export const TRANSPORTS = ['KTX', '버스', '자차', '조합차량', '동승', '도보'];
export const CAR = '자차';
export const NO_FARE = ['조합차량', '동승', '도보'];          // 운임 0원
export const RECEIPT_TRANSPORTS = ['KTX', '버스', '자차'];   // 운임 영수증 필수
// 자가용 출장 사실 증빙 (여비규정 제9조의5③): 직원이 증빙 방법을 고름
//  '고속도로' = 하이패스 이용내역·고속도로 통행영수증 (구간마다), '국도' = 주유소 카드전표·현금영수증 (출장 전체에서 1장 이상)
export const ROADS = ['고속도로', '국도'];
export const ROAD_LABEL = { 고속도로: '하이패스(고속도로) 증빙', 국도: '주유(국도) 증빙' };
// 자가용 운임: 철도운임이 원칙, 철도를 이용할 수 없으면 버스운임 (여비규정 별표1 비고4)
//  사유 없음 → 같은 구간 KTX(또는 버스) 요금과 자가용 실비 중 적은 금액
//  사유 1~5 → 담당자가 인정하면 자가용 실비, 인정하지 않으면 철도·버스 요금
export const CAR_RAIL = '자가용 승용차를 이용하여 공무로 출장하는 경우';   // 이 경우만 철도·버스 운임을 직원이 넣어 청구
export const BASE_KINDS = ['KTX', '버스', '없음', '담당자', '직원'];   // 직원 = 사유 없음으로 직원이 넣은 대중교통 요금      // 같은 구간 기준 교통 (없음 = 대중교통 없음·경로가 매우 복잡, 사유 1번·2번만)
export const FARE_REASONS = [
  '대중교통 이용', '도보', CAR_RAIL,
  '1. 산간오지·도서벽지 등 대중교통수단이 없어 자가용을 이용할 수밖에 없는 경우',
  '2. 출장 경로가 매우 복잡·다양하여 대중교통을 사실상 이용할 수 없는 경우',
  '3. 공무 목적상 부득이하게 심야 시간대에 이용하거나 긴급한 사유가 있는 경우',
  '4. 자가용을 이용하는 것이 운임이 더 적게 드는 경우',
  '5. 무거운 짐을 운반해야 하는 경우',
  '해당없음',
];

// 국외 여비 (조합 사무규칙 제13조 → 공단 여비규정 별표3, 일반직 이하 기준)
//  일비·식비: 하루 달러 정액 (식비는 제공받은 끼니만큼 3분의 1씩 줄임), 숙박비: 실비(1박 상한), 교통비: 실비(원화)
export const ABROAD = {
  DAILY_USD: 30,
  GRADES: { 가: { meal: 81, lodging: 176 }, 나: { meal: 59, lodging: 137 }, 다: { meal: 44, lodging: 106 }, 라: { meal: 37, lodging: 81 } },
  GRADE_EXAMPLES: {
    가: '뉴욕, 도쿄, 런던, 로스앤젤레스, 모스크바, 샌프란시스코, 싱가포르, 워싱턴 D.C., 제네바, 파리, 홍콩',
    나: '일본·미국·캐나다(가 도시 외), 베이징, 타이완, 오스트레일리아, 독일·영국·프랑스(가 도시 외)·스페인·이탈리아 등 서유럽, 아랍에미리트, 사우디아라비아 등',
    다: '중국(베이징 외), 말레이시아, 인도네시아, 필리핀, 태국, 뉴질랜드, 브라질, 체코 등',
    라: '베트남, 몽골, 캄보디아, 라오스, 미얀마, 네팔, 우즈베키스탄 등',
  },
  MAX_FARES: 20,
};
const usd = v => { const n = Number(String(v == null ? '' : v).replace(/[,\s$]/g, '')); return n > 0 ? Math.round(n * 100) / 100 : 0; };
export function tripDays(s, e) {
  const out = []; const d = new Date(String(s) + 'T00:00:00Z'), end = new Date(String(e) + 'T00:00:00Z');
  for (; d <= end && out.length < 62; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}
// input: { days: [{date, provided: 제공받은 끼니 0~3, lodgingUsd}], fares: [{date, desc, krw}] }
// ab: { country, city, grade, fx }  →  rows (날짜마다 1줄 + 교통비 1줄씩), totals(원), usd(달러 합계)
export function computeAbroad(input, trip, ab) {
  const G = ABROAD.GRADES[ab && ab.grade];
  const fx = Number(ab && ab.fx);
  if (!G || !(fx > 0)) throw new Error('국외 출장 정보(등급·환율)가 없어요. 담당자에게 문의해 주세요.');
  const place = [ab.country, ab.city].filter(Boolean).join(' ');
  const inDays = Array.isArray(input && input.days) ? input.days : [];
  const days = tripDays(trip.start_date, trip.end_date);
  const krw = u => Math.round(u * fx);
  const rows = days.map((date, i) => {
    const x = inDays.find(d => d && d.date === date) || {};
    const provided = Math.min(3, Math.max(0, Math.floor(Number(x.provided) || 0)));
    const mealUsd = Math.round(G.meal * (3 - provided) / 3 * 100) / 100;
    const lodgingUsd = date === String(trip.end_date) ? 0 : usd(x.lodgingUsd);
    if (lodgingUsd > G.lodging) throw new Error(date.slice(5).replace('-', '/') + ' 숙박비 $' + lodgingUsd + '가 1박 상한 $' + G.lodging + '을 넘어요.');
    return { no: i + 1, date, origin: place, waypoint: '', destination: place, transport: '', km: 0, fare: 0,
      daily: krw(ABROAD.DAILY_USD), meal: krw(mealUsd), lodging: krw(lodgingUsd), etc: 0,
      usd: { daily: ABROAD.DAILY_USD, meal: mealUsd, lodging: lodgingUsd, provided } };
  });
  const fares = (Array.isArray(input && input.fares) ? input.fares : []).filter(f => f && (String(f.desc || '').trim() || toWon(f.krw)));
  if (fares.length > ABROAD.MAX_FARES) throw new Error('교통비·준비금은 ' + ABROAD.MAX_FARES + '건까지 넣을 수 있어요.');
  fares.forEach((f, k) => {
    // 준비금: 비자·예방접종·여행자보험 등 실비 (사무규칙 제13조①3호, 여비규정 제10조) → 청구서 '기타' 칸
    const prep = f.kind === '준비금', label = prep ? '준비금' : '교통비';
    const desc = String(f.desc || '').trim().slice(0, 40), amount = toWon(f.krw), date = String(f.date || trip.start_date);
    if (!desc || !amount) throw new Error(label + ' ' + (k + 1) + '번째: 내용과 금액(원)을 모두 넣으세요.');
    if (!days.includes(date)) throw new Error(label + ' ' + (k + 1) + '번째: 날짜가 출장 기간을 벗어났어요.');
    rows.push({ no: rows.length + 1, date, origin: desc, waypoint: '', destination: '', transport: prep ? '준비금' : '실비', km: 0, fare: prep ? 0 : amount,
      daily: 0, meal: 0, lodging: 0, etc: prep ? amount : 0, abroadFare: true });
  });
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  const totals = { km: 0, fare: sum('fare'), daily: sum('daily'), lodging: sum('lodging'), meal: sum('meal'), etc: sum('etc') };
  totals.total = totals.fare + totals.daily + totals.lodging + totals.meal + totals.etc;
  const u = k => Math.round(rows.reduce((a, r) => a + (r.usd ? r.usd[k] : 0), 0) * 100) / 100;
  totals.usd = { daily: u('daily'), meal: u('meal'), lodging: u('lodging') };
  return { rows, totals, unionCar: false };
}
// 국외 증빙: 숙박비를 넣은 날과 교통비 줄마다 그 영수증
export function abroadEvidence(rows, files) {
  const at = i => (files || []).filter(f => f && f.row === i).length;
  rows.forEach((r, i) => {
    if (r.lodging > 0 && !at(i)) throw new Error(r.date.slice(5).replace('-', '/') + ' 숙박 영수증을 첨부해 주세요.');
    if (r.abroadFare && !at(i)) throw new Error((r.transport === '준비금' ? '준비금' : '교통비') + ' 「' + r.origin + '」 영수증을 첨부해 주세요.');
  });
}

export const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export const toWon = v => { const n = Number(String(v == null ? '' : v).replace(/[,\s원]/g, '')); return n > 0 ? Math.round(n) : 0; };
export const splitWaypoints = s => String(s || '').split(/[,，;]/).map(v => v.trim()).filter(Boolean);
const norm = s => String(s || '').replace(/\s/g, '');
// 출발지 = 도착지 이고 경과지가 없으면 이동 없음
export const isMove = r => !(norm(r.origin) === norm(r.destination) && !splitWaypoints(r.waypoint).length);

// 자가용 1km 단가 = 보통휘발유 평균가 ÷ 연비 10km + 차량 소모품비 (사무규칙 별지 서식)
export const CAR_CONSUMABLE = 106;
export const carRate = (price, consumable = CAR_CONSUMABLE) => Math.round(price / 10 + consumable);
// 기간별 소모품비 [{start_date, amount}] 중 그날 유효한 값 (없으면 기본 106원)
export function consumableFor(list, date) {
  const hit = (list || []).filter(x => String(x.start_date) <= String(date)).sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)))[0];
  return hit ? Number(hit.amount) : CAR_CONSUMABLE;
}

// 유류대: 출장 시작일 기준 가장 최근 단가
export function fuelRateFor(rates, day) {
  let rate = 0;
  [...rates].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    .forEach(r => { if (String(r.start_date) <= day) rate = r.rate; });
  return rate || 307;
}

// 식수: [{day|null, meals}] → { 'yyyy-MM-dd': 끼, '*': 전체 } 또는 null
export function mealPlan(list) {
  if (!list || !list.length) return null;
  const p = {};
  list.forEach(m => { p[m.day ? String(m.day) : '*'] = m.meals; });
  return p;
}

// 입력 줄 검증 + 금액 계산
// input: [{no, date, origin, waypoint, destination, transport, km, fare, meals, mealReason, lodging, etc, daily(직접 입력, ''=자동)}]
// trip: { start_date, end_date }, opts: { inner, innerLong, fuelRate }
export function computeRows(input, trip, opts) {
  const list = (Array.isArray(input) ? input : []).filter(r => r && (
    String(r.destination || '').trim() || String(r.waypoint || '').trim() || Number(r.km) || Number(r.fare) || Number(r.lodging) || Number(r.etc)));
  if (!list.length) throw new Error('청구 내역을 1줄 이상 입력해 주세요.');
  if (list.length > RULES.MAX_ROWS) throw new Error('청구 내역은 최대 ' + RULES.MAX_ROWS + '줄까지 입력할 수 있어요.');

  const rows = list.map((r, i) => {
    const no = Math.floor(Number(r.no)) > 0 ? Math.floor(Number(r.no)) : i + 1;
    const n = no + '번째 구간: ';
    const date = String(r.date || '').trim();
    if (!isDate(date)) throw new Error(n + '일자를 입력해 주세요.');
    // 전일 숙박: 출장 첫날 바로 전날, 숙박비만 (일비·식비·운임 없음)
    const pre = r.preNight === true && date === dayBefore(trip.start_date);
    if (!pre && (date < String(trip.start_date) || date > String(trip.end_date))) throw new Error(n + '일자가 출장 기간을 벗어났어요.');
    if (pre) {
      const place = String(r.destination || r.origin || '').trim();
      if (!place) throw new Error(n + '전일 숙박 장소를 입력해 주세요.');
      const lodging = toWon(r.lodging), lodgingType = LODGING_TYPES[r.lodgingType] ? r.lodgingType : '';
      return { no, date, origin: place, waypoint: '', destination: place, transport: '', km: 0, fare: 0, carFare: 0, baseKind: '', baseFare: 0, baseAuto: false, baseInfo: '', baseWhy: '',
        meals: 0, meal: 0, mealReason: '', lodging, preLodging: lodging, lodgingType, lodgingReason: String(r.lodgingReason || '').trim().slice(0, 100), lodgingPlace: String(r.lodgingPlace || '').trim().slice(0, 30),
        etc: 0, daily: 0, road: '', proofWith: null, dailyManual: null, needsProof: false, preNight: true };
    }
    const origin = String(r.origin || '').trim().slice(0, 60), destination = String(r.destination || '').trim().slice(0, 60);
    const waypoint = splitWaypoints(r.waypoint).map(w => w.slice(0, 60)).join(', ');
    if (!origin || !destination) throw new Error(n + '출발지와 도착지를 모두 입력해 주세요.');
    if (splitWaypoints(waypoint).length > RULES.MAX_WAYPOINTS) throw new Error(n + '경과지는 최대 ' + RULES.MAX_WAYPOINTS + '곳입니다.');
    const move = isMove({ origin, waypoint, destination });
    const transport = String(r.transport || '').trim();
    if (transport && !TRANSPORTS.includes(transport)) throw new Error(n + '교통편이 올바르지 않아요.');
    if (move && !transport) throw new Error(n + '교통편을 선택해 주세요.');
    const km = move ? Math.max(0, Math.round((Number(r.km) || 0) * 10) / 10) : 0;
    if (transport === CAR && move && km <= 0) throw new Error(n + '자차는 이동거리가 필요합니다.');
    const meals = opts.inner ? 0 : Math.min(RULES.MAX_MEALS, Math.max(0, Math.floor(Number(r.meals) || 0)));
    const car = transport === CAR && move;
    const carFare = car ? Math.round(km * opts.fuelRate) : 0;
    const baseKind = car && BASE_KINDS.includes(r.baseKind) ? r.baseKind : '';
    const baseFare = baseKind && baseKind !== '없음' ? toWon(r.baseFare) : 0;
    if (car && opts.requireBase) {
      if (!baseKind) throw new Error(n + '같은 구간을 철도(KTX)나 버스로 가면 얼마인지 골라 주세요.');
      if (baseKind !== '없음' && !baseFare) throw new Error(n + '같은 구간 ' + (baseKind === 'KTX' ? '열차' : '버스') + ' 요금(편도)을 넣어 주세요.');
    }
    // 철도·버스 기준으로 지급: 자가용 실비와 기준 요금 중 적은 금액 (대중교통 없음이면 실비)
    const railFare = baseKind && baseKind !== '없음' ? Math.min(carFare, baseFare) : carFare;
    return {
      no, date, origin, waypoint, destination, transport, km,
      fare: car ? (opts.carMode === 'rail' && baseKind ? railFare : carFare) : transport === CAR ? 0 : NO_FARE.includes(transport) ? 0 : toWon(r.fare),
      carFare, baseKind, baseFare, userBase: car ? toWon(r.userBase) : 0,
      // 기준 요금을 서버가 자동 조회했는지 (조회 결과 설명)
      baseAuto: !!(car && baseKind && r.baseAuto === true), baseInfo: car && baseKind ? String(r.baseInfo || '').slice(0, 80) : '',
      baseWhy: car && baseKind && r.baseAuto === true ? String(r.baseWhy || '').slice(0, 80) : '',   // 담당자용: 버스 기준이 된 이유
      meals, meal: meals * RULES.MEAL_PRICE, mealReason: String(r.mealReason || '').trim().slice(0, 100),
      lodging: toWon(r.lodging), lodgingType: LODGING_TYPES[r.lodgingType] ? r.lodgingType : '',
      lodgingReason: String(r.lodgingReason || '').trim().slice(0, 100), lodgingPlace: String(r.lodgingPlace || '').trim().slice(0, 30),
      etc: toWon(r.etc), daily: 0,
      road: transport === CAR && move && ROADS.includes(r.road) ? r.road : '',
      // 하이패스 증빙을 앞 구간 사진으로 함께 (그 구간 번호, 0부터)
      proofWith: transport === CAR && move && r.road === '고속도로' && Number.isInteger(r.proofWith) && r.proofWith >= 0 && r.proofWith < i ? r.proofWith : null,
      // 일비 직접 입력은 담당자 수정에서만 (직원이 보낸 값은 버림)
      dailyManual: !opts.allowManualDaily || String(r.daily == null ? '' : r.daily).trim() === '' ? null : toWon(r.daily),
      needsProof: move && r.needsProof === true,
    };
  });

  // 숙박비: 숙박한 밤마다 1번, 마지막 날은 없음 (여비규정 제8조⑥), 하룻밤 상한 (성수기 등 사유가 있으면 상한의 30%까지 더)
  const nights = {};
  rows.forEach(r => {
    if (!r.lodging) return;
    const n = r.no + '번째 구간(' + r.date + ') 숙박비: ';
    if (r.date >= String(trip.end_date)) throw new Error(n + '출장 마지막 날은 숙박비를 청구할 수 없어요.');
    if (nights[r.date]) throw new Error(n + '같은 날 숙박비는 한 번만 청구할 수 있어요.');
    nights[r.date] = true;
    if (!r.lodgingType) throw new Error(n + '숙박 지역을 고르세요.');
    const cap = LODGING_TYPES[r.lodgingType].cap, peak = Math.floor(cap * (1 + RULES.LODGING_PEAK));
    if (r.lodging > peak) throw new Error(n + LODGING_TYPES[r.lodgingType].label + ' 상한 ' + cap.toLocaleString('ko-KR') + '원(성수기 등 ' + peak.toLocaleString('ko-KR') + '원)을 넘을 수 없어요.');
    if (r.lodging > cap && !r.lodgingReason) throw new Error(n + '상한 ' + cap.toLocaleString('ko-KR') + '원을 넘으면 사유(성수기 등)를 적으세요.');
    if (r.lodging <= cap) r.lodgingReason = '';
  });

  // 일비: 날짜별 1회 (근무지내는 출장 시간 기준). 전체 이동거리 300km 이상이면 날마다 5천원 더함
  // 조합·법인 차량을 탄 날만 1만원 감액
  const totalKm = rows.reduce((a, r) => a + r.km, 0);
  const carDays = new Set(rows.filter(r => r.transport === '조합차량').map(r => r.date));
  const unionCar = carDays.size > 0;
  const full = opts.inner ? (opts.innerLong ? RULES.INNER_DAILY_LONG : RULES.INNER_DAILY_SHORT)
    : RULES.DAILY_BASE;
  const longExtra = !opts.inner && totalKm >= RULES.DAILY_LONG_KM ? RULES.DAILY_LONG_EXTRA : 0;
  // 근무지내 왕복 2km 이내: 여비 없음
  const moved = rows.filter(r => isMove(r));
  const tooShort = !!opts.inner && moved.length > 0 && moved.every(r => r.km > 0) && totalKm <= RULES.INNER_NONE_KM;
  const seen = {};
  rows.forEach(r => { if (r.preNight) return; if (!seen[r.date]) { seen[r.date] = true; r.daily = tooShort ? 0 : Math.max(0, full - (carDays.has(r.date) ? RULES.UNION_CAR_DAILY_CUT : 0)) + longExtra; } });
  rows.forEach(r => { if (r.dailyManual != null && !r.preNight) r.daily = r.dailyManual; });

  // 하루 식비 상한
  const used = {};
  rows.forEach(r => { const u = used[r.date] || 0; r.meal = Math.max(0, Math.min(r.meal, RULES.MEAL_DAY_MAX - u)); used[r.date] = u + r.meal; });

  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  const totals = { km: Math.round(totalKm * 10) / 10, fare: sum('fare'), daily: sum('daily'), lodging: sum('lodging'), meal: sum('meal'), etc: sum('etc') };
  totals.total = totals.fare + totals.daily + totals.lodging + totals.meal + totals.etc;
  return { rows, totals, unionCar, tooShort };
}

// 제출 전체 검증 (구분·사유·계좌·영수증)
// files: 운임 영수증 [{row: 구간 번호(0부터) 또는 null}]
export function checkClaim(c, rows, files) {
  if (c.category === '국외' && !c.abroad) throw new Error('국외 출장은 담당자가 국외 출장으로 만든 출장에서만 청구할 수 있어요. 담당자에게 문의해 주세요.');
  if (c.abroad && c.category !== '국외') throw new Error('국외 출장입니다.');
  if (!CATEGORIES.includes(c.category)) throw new Error('구분을 선택해 주세요.');
  if (c.category === '기타' && !String(c.categoryEtc || '').trim()) throw new Error('구분이 기타이면 내용을 입력해 주세요.');
  carReasonCheck(rows, c.fareReason, c.fareReasonDetail);
  if (!String(c.bank || '').trim() || !String(c.account || '').trim() || !String(c.holder || '').trim()) throw new Error('입금 계좌 정보를 모두 입력해 주세요.');
  if (!/^[\d-]+$/.test(String(c.account).trim())) throw new Error('계좌번호는 숫자와 - 만 입력해 주세요.');
  if (c.abroad) abroadEvidence(rows, files); else evidenceCheck(rows, files);
  if (c.noDouble !== true) throw new Error('공단에서 이 출장의 여비를 받지 않았는지 확인해 주세요. (사무규칙 제11조⑥)');
}

// 자가용 사유 확인: 사유 없음이면 철도·버스 요금, 1~5번이면 구체적 설명이 필요
export function carReasonCheck(rows, reason, detail) {
  const cars = rows.filter(r => r.transport === CAR && r.km > 0);
  if (!cars.length) return;
  reason = String(reason || '');
  if (reason === CAR_RAIL) {   // 사유 없음: 같은 구간 대중교통 요금으로 청구
    const miss = cars.find(r => !r.baseKind || (r.baseKind !== '없음' && !(r.baseFare > 0)));
    if (miss) throw new Error(miss.no + '번째 구간: 같은 구간 철도운임이나 버스운임(편도)을 넣어 주세요.');
    return;
  }
  if (!/^[1-5]\./.test(reason)) throw new Error('자가용 이용 사유를 고르세요. 1~5번에 해당하지 않으면 [자가용 승용차를 이용하여 공무로 출장하는 경우]를 골라 철도·버스 운임으로 청구해 주세요.');
  if (String(detail || '').trim().length < 5) throw new Error('자가용 이용 사유를 구체적으로 적어 주세요. (담당자가 보고 실비 지급 여부를 판단해요)');
}
// 담당자 판단에 따라 자가용 구간 운임 다시 계산 (decision: 'actual' 실비 인정, 'rail' 철도·버스 요금)
export function applyCarDecision(rows, decision) {
  const out = rows.map(r => {
    if (r.transport !== CAR || !(r.km > 0) || r.carFare == null) return r;
    const rail = r.baseKind && r.baseKind !== '없음' ? Math.min(r.carFare, r.baseFare) : r.carFare;
    return { ...r, fare: decision === 'rail' ? rail : r.carFare };
  });
  const sum = k => out.reduce((a, r) => a + (r[k] || 0), 0);
  const totals = { km: Math.round(out.reduce((a, r) => a + (r.km || 0), 0) * 10) / 10, fare: sum('fare'), daily: sum('daily'), lodging: sum('lodging'), meal: sum('meal'), etc: sum('etc') };
  totals.total = totals.fare + totals.daily + totals.lodging + totals.meal + totals.etc;
  return { rows: out, totals };
}
// 전일 숙박: 출장 첫날의 전날 (yyyy-MM-dd)
export function dayBefore(d) { const t = new Date(String(d) + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); }
// 전일 숙박 담당자 판단: 인정이면 숙박비 그대로, 불인정이면 0원
export function applyPreNight(rows, decision) {
  const out = rows.map(r => (r.preNight ? { ...r, lodging: decision === 'no' ? 0 : (r.preLodging ?? r.lodging) } : r));
  const sum = k => out.reduce((a, r) => a + (r[k] || 0), 0);
  const totals = { km: Math.round(out.reduce((a, r) => a + (r.km || 0), 0) * 10) / 10, fare: sum('fare'), daily: sum('daily'), lodging: sum('lodging'), meal: sum('meal'), etc: sum('etc') };
  totals.total = totals.fare + totals.daily + totals.lodging + totals.meal + totals.etc;
  return { rows: out, totals };
}
export const preNightPending = (rows, pre) => (rows || []).some(r => r.preNight) && !(pre && pre.decision);
// 자가용 사유 판단이 필요한 청구 (사유 1~5)
export const carPending = (rows, reason, decision) => !decision && /^[1-5]\./.test(String(reason || '')) && (rows || []).some(r => r.transport === CAR && r.km > 0);

// 구간별 증빙 확인 (제출 전에 막음)
//  KTX·버스: 그 구간 승차권·영수증 / 자차 고속도로: 그 구간 통행영수증 또는 하이패스 이용내역
//  자차 국도: 국도로 다닌 구간 중 한 곳 이상에 주유소 카드전표·현금영수증 / 통행료·주차비를 적었으면 그 구간 영수증
export function evidenceCheck(rows, files) {
  const own = i => (files || []).filter(f => f && f.row === i && f.kind !== 'base').length;
  // 앞 구간 하이패스 사진으로 함께 증빙한 구간
  const shared = (r) => r.proofWith != null && rows[r.proofWith] && rows[r.proofWith].transport === CAR && rows[r.proofWith].road === '고속도로' && own(r.proofWith) > 0;
  const at = i => own(i) || (rows[i] && shared(rows[i]) ? 1 : 0);
  const name = r => r.no + '번째 구간(' + r.date.slice(5).replace('-', '/') + ' ' + r.origin + ' → ' + r.destination + ')';
  const road = [];
  rows.forEach((r, i) => {
    if (isMove(r)) {
      if ((r.transport === 'KTX' || r.transport === '버스') && !at(i)) throw new Error(name(r) + ': 승차권이나 영수증을 첨부해 주세요.');
      if (r.transport === CAR) {
        if (!ROADS.includes(r.road)) throw new Error(name(r) + ': 자가용 증빙 방법(하이패스(고속도로) 증빙 또는 주유(국도) 증빙)을 고르세요.');
        if (r.road === '고속도로' && !at(i)) throw new Error(name(r) + ': 하이패스 이용내역이나 고속도로 통행영수증을 첨부해 주세요. (여비규정 제9조의5③)');
        if (r.road === '국도') road.push(i);
      }
    }
    // 통행료·주차비는 어느 구간이든 영수증
    if (r.etc > 0 && !at(i)) throw new Error(name(r) + ': 통행료·주차비 영수증을 첨부해 주세요.');
  });
  if (road.length && !road.some(at)) throw new Error('주유 영수증으로 증빙하는 구간이 있으면 출장지나 이동 경로의 주유소 카드전표·현금영수증을 1장 이상 첨부해 주세요. (여비규정 제9조의5③)');
}

// 구분 확인: 모든 장소가 같은 시·군이면 근무지내, 다른 시·군이고 12km 이상이면 근무지외 (여비규정 제3조②)
// places: 이동 구간마다 [주소...] (길찾기 결과). 주소를 모르면 판단하지 않음
export function categoryCheck(category, placesPerLeg, totalKm) {
  if (category === '근무지외' && totalKm > 0 && totalKm < RULES.INNER_KM) return '왕복 ' + totalKm + 'km로 12km 미만이라 근무지내 출장이에요. 구분을 근무지내로 바꿔 주세요.';
  const all = placesPerLeg.flat();
  if (!all.length || all.some(a => !siGun(a))) return null;
  const set = [...new Set(all.map(siGun))];
  if (category === '근무지외' && set.length === 1) return '모든 장소가 ' + set[0] + ' 안이라 근무지내 출장이에요. 구분을 근무지내로 바꿔 주세요.';
  if (category === '근무지내' && set.length > 1 && totalKm >= RULES.INNER_KM) return '다른 시·군(' + set.join(', ') + ')을 오가서 근무지외 출장이에요. 구분을 근무지외로 바꿔 주세요.';
  return null;
}

// 경로 증빙이 필요한 구간: 화면에서 거리를 고친 구간, 또는 서버 길찾기와 크게 다른 구간 (5km·10% 넘게)
export const needsRouteProof = (row, kakaoKm) =>
  row.needsProof || (kakaoKm != null && Math.abs(kakaoKm - row.km) > Math.max(5, kakaoKm * 0.1));

// 담당자 검토: 증빙을 눈으로 확인해야 하는 구간 (사진이 있거나, 운임·숙박·기타 영수증이 필요한 구간)
// files: [{ row_index }] — 나머지 구간(동승·도보·조합 차량 등)은 확인할 증빙이 없어 자동 통과
export function needsCheck(r, i, files = []) {
  if (files.some(f => f.row_index === i)) return true;
  if (['KTX', '버스', '자차'].includes(r.transport) && isMove(r)) return true;
  return Number(r.lodging) > 0 || Number(r.etc) > 0 || !!r.abroadFare;
}
export const checkNeed = (rows = [], files = []) => rows.map((r, i) => (needsCheck(r, i, files) ? i : -1)).filter(i => i >= 0);

// ── 은행명 표준화: 자유 입력은 그대로 받고, 저장·엑셀에는 표준 이름으로 ──
// (그냥 '농협'은 농협은행인지 지역농협·축협인지 알 수 없어 적은 그대로 둠: 이체 은행 코드가 다름)
const BANKS = [
  ['국민은행', ['국민', '국민은행', 'kb', 'kb국민', 'kb국민은행', '케이비']],
  ['신한은행', ['신한', '신한은행', '조흥']],
  ['우리은행', ['우리', '우리은행']],
  ['하나은행', ['하나', '하나은행', 'keb하나', 'keb하나은행', '외환', '외환은행']],
  ['농협은행', ['농협은행', 'nh', 'nh농협', 'nh농협은행']],
  ['기업은행', ['기업', '기업은행', 'ibk', 'ibk기업', 'ibk기업은행']],
  ['카카오뱅크', ['카뱅', '카카오', '카카오뱅크', 'kakao']],
  ['토스뱅크', ['토스', '토스뱅크']],
  ['케이뱅크', ['케이뱅크', 'k뱅크', 'kbank']],
  ['SC제일은행', ['sc', 'sc제일', 'sc제일은행', '제일', '제일은행', '스탠다드차타드']],
  ['씨티은행', ['씨티', '씨티은행', '시티', '시티은행', '한국씨티', '한국씨티은행']],
  ['iM뱅크', ['대구', '대구은행', 'dgb', 'dgb대구', 'dgb대구은행', 'im뱅크', '아이엠뱅크']],
  ['부산은행', ['부산', '부산은행', 'bnk부산', 'bnk부산은행']],
  ['경남은행', ['경남', '경남은행', 'bnk경남', 'bnk경남은행']],
  ['광주은행', ['광주', '광주은행']],
  ['전북은행', ['전북', '전북은행']],
  ['제주은행', ['제주', '제주은행']],
  ['수협은행', ['수협', '수협은행', 'sh수협', 'sh수협은행']],
  ['우체국', ['우체국', '우정사업본부', '우편']],
  ['새마을금고', ['새마을', '새마을금고', 'mg', 'mg새마을금고']],
  ['신협', ['신협', '신용협동조합']],
  ['산업은행', ['산업', '산업은행', 'kdb', 'kdb산업은행']],
];
const BANK_KEY = new Map(BANKS.flatMap(([name, alias]) => [name, ...alias].map(a => [a.toLowerCase(), name])));
export function normBank(v) {
  const s = String(v ?? '').trim();
  const k = s.toLowerCase().replace(/[\s()·.\-]/g, '');
  return BANK_KEY.get(k) || s;   // 모르는 이름은 적은 그대로
}
