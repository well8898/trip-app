// 여비 계산 규칙 — 서버가 화면에서 온 값을 믿지 않고 여기서 다시 계산 (Apps Script validateRows_ 와 같은 기준)

export const RULES = {
  DAILY_BASE: 25000,            // 일비 (1일)
  DAILY_LONG: 30000,            // 전체 이동거리가 DAILY_LONG_KM 초과 시
  DAILY_LONG_KM: 300,
  INNER_DAILY_LONG: 30000,      // 근무지내 4시간 이상
  INNER_DAILY_SHORT: 20000,     // 근무지내 4시간 미만
  UNION_CAR_DAILY_CUT: 10000,   // 조합차량·법인차량 이용 시 1일 일비 감액
  MEAL_PRICE: 8400,             // 식비 1끼
  MEAL_DAY_MAX: 25000,          // 하루 식비 상한
  MAX_MEALS: 3,
  MAX_ROWS: 31,
  MAX_WAYPOINTS: 5,
};
export const CATEGORIES = ['근무지내', '근무지외', '국외', '기타'];
export const INNER = '근무지내';
export const INNER_HOURS = ['4시간 이상', '4시간 미만'];
// 교통편 (청구서 교통편 칸에 그대로 적힘)
export const TRANSPORTS = ['KTX', '버스', '자차', '조합차량', '동승', '도보'];
export const CAR = '자차';
export const NO_FARE = ['조합차량', '동승', '도보'];          // 운임 0원
export const RECEIPT_TRANSPORTS = ['KTX', '버스', '자차'];   // 운임 영수증 필수
export const FARE_REASONS = [
  '대중교통 이용', '도보',
  '1. 산간오지 도서벽지 등 대중교통수단이 없어 자가용을 이용할 수 밖에 없는 경우',
  '2. 출장경로가 매우 복잡 다양하여 대중교통을 사실상 이용할 수 없는 경우',
  '3. 공무목적상 부득이한 심야시간대 이용 또는 긴급한 사유가 있는 경우',
  '4. 자가용을 이용함으로써 운임이 적게 소요되는 경우',
  '5. 하중이 무거운 수하물을 운송해야 하는 경우',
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
// trip: { start_date, end_date }, opts: { inner, innerLong, fuelRate, plan }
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
      lodging: toWon(r.lodging), etc: toWon(r.etc), daily: 0,
      dailyManual: String(r.daily == null ? '' : r.daily).trim() === '' ? null : toWon(r.daily),
      needsProof: move && r.needsProof === true,
    };
  });

  // 일비: 날짜별 1회, 전체 이동거리 기준 (근무지내는 출장 시간 기준), 조합·법인차량이면 1일 감액
  const totalKm = rows.reduce((a, r) => a + r.km, 0);
  const unionCar = rows.some(r => r.transport === '조합차량') || !!opts.unionCar;
  const full = opts.inner ? (opts.innerLong ? RULES.INNER_DAILY_LONG : RULES.INNER_DAILY_SHORT)
    : totalKm > RULES.DAILY_LONG_KM ? RULES.DAILY_LONG : RULES.DAILY_BASE;
  const rate = Math.max(0, full - (unionCar ? RULES.UNION_CAR_DAILY_CUT : 0));
  const seen = {};
  rows.forEach(r => { if (!seen[r.date]) { seen[r.date] = true; r.daily = rate; } });
  rows.forEach(r => { if (r.dailyManual != null) r.daily = r.dailyManual; });

  // 담당자가 정한 식수: 그 날짜 첫 구간에 그 끼니, 같은 날 다른 구간은 0끼. 사유를 적고 바꿨으면 그 값 + 기록
  const plan = opts.inner ? null : opts.plan;
  if (plan) {
    const planSeen = {};
    rows.forEach(r => {
      const n = Object.prototype.hasOwnProperty.call(plan, r.date) ? plan[r.date] : plan['*'];
      if (n == null) return;
      const first = !planSeen[r.date];
      planSeen[r.date] = true;
      if (first && r.mealReason && r.meals !== n) r.mealChange = { from: n, to: r.meals, reason: r.mealReason };
      else r.meals = first ? n : 0;
      r.meal = r.meals * RULES.MEAL_PRICE;
    });
  }
  // 하루 식비 상한
  const used = {};
  rows.forEach(r => { const u = used[r.date] || 0; r.meal = Math.max(0, Math.min(r.meal, RULES.MEAL_DAY_MAX - u)); used[r.date] = u + r.meal; });

  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  const totals = { km: Math.round(totalKm * 10) / 10, fare: sum('fare'), daily: sum('daily'), lodging: sum('lodging'), meal: sum('meal'), etc: sum('etc') };
  totals.total = totals.fare + totals.daily + totals.lodging + totals.meal + totals.etc;
  return { rows, totals, unionCar };
}

// 제출 전체 검증 (구분·사유·계좌·영수증)
export function checkClaim(c, rows, receiptsCount) {
  if (!CATEGORIES.includes(c.category)) throw new Error('구분을 선택하세요.');
  if (c.category === '기타' && !String(c.categoryEtc || '').trim()) throw new Error('구분이 기타이면 내용을 입력하세요.');
  if (rows.some(r => r.transport === CAR && r.km > 0) && !/^[1-5]\./.test(c.fareReason || '')) {
    throw new Error('자차를 이용한 구간이 있으면 운임청구사유를 1~5번 중에서 선택하세요.');
  }
  if (!String(c.bank || '').trim() || !String(c.account || '').trim() || !String(c.holder || '').trim()) throw new Error('입금 계좌 정보를 모두 입력하세요.');
  if (!/^[\d-]+$/.test(String(c.account).trim())) throw new Error('계좌번호는 숫자와 - 만 입력하세요.');
  if (rows.some(r => isMove(r) && RECEIPT_TRANSPORTS.includes(r.transport)) && !receiptsCount) {
    throw new Error('KTX·버스·자차를 이용한 구간이 있으면 운임 영수증을 1장 이상 첨부하세요.');
  }
}

// 경로 증빙이 필요한 구간: 화면에서 거리를 고친 구간, 또는 서버 길찾기와 크게 다른 구간 (5km·10% 넘게)
export const needsRouteProof = (row, kakaoKm) =>
  row.needsProof || (kakaoKm != null && Math.abs(kakaoKm - row.km) > Math.max(5, kakaoKm * 0.1));
