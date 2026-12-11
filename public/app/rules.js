// 여비 계산 규칙 — 서버가 화면에서 온 값을 믿지 않고 여기서 다시 계산 (Apps Script validateRows_ 와 같은 기준)

export const RULES = {
  DAILY_BASE: 25000,            // 일비 (1일)
  DAILY_LONG: 30000,            // 전체 이동거리가 DAILY_LONG_KM 이상 (여비규정 별표1 비고11)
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
// 숙박비 상한 (별표1)
export const LODGING_TYPES = {
  서울: { label: '서울', cap: 100000 },
  광역: { label: '광역시·제주·강원·세종', cap: 80000 },
  기타: { label: '그 밖의 지역', cap: 70000 },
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
export const CATEGORIES = ['근무지내', '근무지외', '국외', '기타'];   // 청구서 칸 (국외는 앱에서 받지 않음)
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
export const ROAD_LABEL = { 고속도로: '하이패스·통행영수증', 국도: '주유 영수증' };
export const FARE_REASONS = [
  '대중교통 이용', '도보',
  '1. 산간오지·도서벽지 등 대중교통수단이 없어 자가용을 이용할 수밖에 없는 경우',
  '2. 출장 경로가 매우 복잡·다양하여 대중교통을 사실상 이용할 수 없는 경우',
  '3. 공무 목적상 부득이하게 심야 시간대에 이용하거나 긴급한 사유가 있는 경우',
  '4. 자가용을 이용하는 것이 운임이 더 적게 드는 경우',
  '5. 무거운 짐을 운반해야 하는 경우',
  '해당없음',
];

export const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export const toWon = v => { const n = Number(String(v == null ? '' : v).replace(/[,\s원]/g, '')); return n > 0 ? Math.round(n) : 0; };
export const splitWaypoints = s => String(s || '').split(/[,，;]/).map(v => v.trim()).filter(Boolean);
const norm = s => String(s || '').replace(/\s/g, '');
// 출발지 = 도착지 이고 경과지가 없으면 이동 없음
export const isMove = r => !(norm(r.origin) === norm(r.destination) && !splitWaypoints(r.waypoint).length);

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
  if (!list.length) throw new Error('청구 내역을 1줄 이상 입력하세요.');
  if (list.length > RULES.MAX_ROWS) throw new Error('청구 내역은 최대 ' + RULES.MAX_ROWS + '줄까지 입력할 수 있습니다.');

  const rows = list.map((r, i) => {
    const no = Math.floor(Number(r.no)) > 0 ? Math.floor(Number(r.no)) : i + 1;
    const n = no + '번째 구간: ';
    const date = String(r.date || '').trim();
    if (!isDate(date)) throw new Error(n + '일자를 입력하세요.');
    if (date < String(trip.start_date) || date > String(trip.end_date)) throw new Error(n + '일자가 출장 기간을 벗어났습니다.');
    const origin = String(r.origin || '').trim(), destination = String(r.destination || '').trim();
    const waypoint = splitWaypoints(r.waypoint).join(', ');
    if (!origin || !destination) throw new Error(n + '출발지와 도착지를 모두 입력하세요.');
    if (splitWaypoints(waypoint).length > RULES.MAX_WAYPOINTS) throw new Error(n + '경과지는 최대 ' + RULES.MAX_WAYPOINTS + '곳입니다.');
    const move = isMove({ origin, waypoint, destination });
    const transport = String(r.transport || '').trim();
    if (transport && !TRANSPORTS.includes(transport)) throw new Error(n + '교통편이 올바르지 않습니다.');
    if (move && !transport) throw new Error(n + '교통편을 선택하세요.');
    const km = move ? Math.max(0, Math.round((Number(r.km) || 0) * 10) / 10) : 0;
    if (transport === CAR && move && km <= 0) throw new Error(n + '자차는 이동거리가 필요합니다.');
    const meals = opts.inner ? 0 : Math.min(RULES.MAX_MEALS, Math.max(0, Math.floor(Number(r.meals) || 0)));
    return {
      no, date, origin, waypoint, destination, transport, km,
      fare: transport === CAR ? Math.round(km * opts.fuelRate) : NO_FARE.includes(transport) ? 0 : toWon(r.fare),
      meals, meal: meals * RULES.MEAL_PRICE, mealReason: String(r.mealReason || '').trim().slice(0, 100),
      lodging: toWon(r.lodging), lodgingType: LODGING_TYPES[r.lodgingType] ? r.lodgingType : '',
      lodgingReason: String(r.lodgingReason || '').trim().slice(0, 100), lodgingPlace: String(r.lodgingPlace || '').trim().slice(0, 30),
      etc: toWon(r.etc), daily: 0,
      road: transport === CAR && move && ROADS.includes(r.road) ? r.road : '',
      dailyManual: String(r.daily == null ? '' : r.daily).trim() === '' ? null : toWon(r.daily),
      needsProof: move && r.needsProof === true,
    };
  });

  // 숙박비: 하룻밤 상한 (성수기 등 사유가 있으면 상한의 30%까지 더)
  rows.forEach(r => {
    if (!r.lodging) return;
    const n = r.no + '번째 구간(' + r.date + ') 숙박비: ';
    if (!r.lodgingType) throw new Error(n + '숙박 지역을 고르세요.');
    const cap = LODGING_TYPES[r.lodgingType].cap, peak = Math.floor(cap * (1 + RULES.LODGING_PEAK));
    if (r.lodging > peak) throw new Error(n + LODGING_TYPES[r.lodgingType].label + ' 상한 ' + cap.toLocaleString('ko-KR') + '원(성수기 등 ' + peak.toLocaleString('ko-KR') + '원)을 넘을 수 없습니다.');
    if (r.lodging > cap && !r.lodgingReason) throw new Error(n + '상한 ' + cap.toLocaleString('ko-KR') + '원을 넘으면 사유(성수기 등)를 적으세요.');
    if (r.lodging <= cap) r.lodgingReason = '';
  });

  // 일비: 날짜별 1회, 전체 이동거리 300km 이상이면 3만원 (근무지내는 출장 시간 기준)
  // 조합·법인 차량을 탄 날만 1만원 감액
  const totalKm = rows.reduce((a, r) => a + r.km, 0);
  const carDays = new Set(rows.filter(r => r.transport === '조합차량').map(r => r.date));
  if (opts.unionCar) rows.forEach(r => carDays.add(r.date));
  const unionCar = carDays.size > 0;
  const full = opts.inner ? (opts.innerLong ? RULES.INNER_DAILY_LONG : RULES.INNER_DAILY_SHORT)
    : totalKm >= RULES.DAILY_LONG_KM ? RULES.DAILY_LONG : RULES.DAILY_BASE;
  // 근무지내 왕복 2km 이내: 여비 없음
  const moved = rows.filter(r => isMove(r));
  const tooShort = !!opts.inner && moved.length > 0 && moved.every(r => r.km > 0) && totalKm <= RULES.INNER_NONE_KM;
  const seen = {};
  rows.forEach(r => { if (!seen[r.date]) { seen[r.date] = true; r.daily = tooShort ? 0 : Math.max(0, full - (carDays.has(r.date) ? RULES.UNION_CAR_DAILY_CUT : 0)); } });
  rows.forEach(r => { if (r.dailyManual != null) r.daily = r.dailyManual; });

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
  if (c.category === '국외') throw new Error('국외 출장은 앱으로 청구할 수 없습니다. 담당자에게 문의하세요.');
  if (!CATEGORIES.includes(c.category)) throw new Error('구분을 선택하세요.');
  if (c.category === '기타' && !String(c.categoryEtc || '').trim()) throw new Error('구분이 기타이면 내용을 입력하세요.');
  if (rows.some(r => r.transport === CAR && r.km > 0) && !/^[1-5]\./.test(c.fareReason || '')) {
    throw new Error('자차를 이용한 구간이 있으면 운임청구사유를 1~5번 중에서 선택하세요.');
  }
  if (!String(c.bank || '').trim() || !String(c.account || '').trim() || !String(c.holder || '').trim()) throw new Error('입금 계좌 정보를 모두 입력하세요.');
  if (!/^[\d-]+$/.test(String(c.account).trim())) throw new Error('계좌번호는 숫자와 - 만 입력하세요.');
  evidenceCheck(rows, files);
  if (c.noDouble !== true) throw new Error('공단에서 이 출장의 여비를 받지 않았는지 확인해 주세요. (사무규칙 제11조⑥)');
}

// 구간별 증빙 확인 (제출 전에 막음)
//  KTX·버스: 그 구간 승차권·영수증 / 자차 고속도로: 그 구간 통행영수증 또는 하이패스 이용내역
//  자차 국도: 국도로 다닌 구간 중 한 곳 이상에 주유소 카드전표·현금영수증 / 통행료·주차비를 적었으면 그 구간 영수증
export function evidenceCheck(rows, files) {
  const at = i => (files || []).filter(f => f && f.row === i).length;
  const name = r => r.no + '번째 구간(' + r.date.slice(5).replace('-', '/') + ' ' + r.origin + ' → ' + r.destination + ')';
  const road = [];
  rows.forEach((r, i) => {
    if (!isMove(r)) return;
    if ((r.transport === 'KTX' || r.transport === '버스') && !at(i)) throw new Error(name(r) + ': 승차권이나 영수증을 첨부하세요.');
    if (r.transport !== CAR) return;
    if (!ROADS.includes(r.road)) throw new Error(name(r) + ': 자가용 증빙 방법(하이패스·통행영수증 또는 주유 영수증)을 고르세요.');
    if (r.road === '고속도로' && !at(i)) throw new Error(name(r) + ': 하이패스 이용내역이나 고속도로 통행영수증을 첨부하세요. (여비규정 제9조의5③)');
    if (r.road === '국도') road.push(i);
    if (r.etc > 0 && !at(i)) throw new Error(name(r) + ': 통행료·주차비 영수증을 첨부하세요.');
  });
  if (road.length && !road.some(at)) throw new Error('주유 영수증으로 증빙하는 구간이 있으면 출장지나 이동 경로의 주유소 카드전표·현금영수증을 1장 이상 첨부하세요. (여비규정 제9조의5③)');
}

// 구분 확인: 모든 장소가 같은 시·군이면 근무지내, 다른 시·군이고 12km 이상이면 근무지외 (여비규정 제3조②)
// places: 이동 구간마다 [주소...] (길찾기 결과). 주소를 모르면 판단하지 않음
export function categoryCheck(category, placesPerLeg, totalKm) {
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
