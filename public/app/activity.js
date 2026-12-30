// 지부 활동비 검사 규칙 — 서버와 앱이 같이 씀 (docs/app/activity.js 는 이 파일의 사본)
export const ACT_ROLES = ['지부장', '대의원'];
export const ACT_BUDGET_NOTE = '지부장: 소속 지부 조합원 1인당 30,000원 / 대의원: 소속 부서 조합원 1인당 15,000원 (예산 편성기준을 준용하여 집행)';

export function branchGroup(region) {
  return region === '본부' ? '본부' : `${region}지부`;
}

const text = v => String(v ?? '').trim();
// 쉼표를 뺀 1~max 정수, 아니면 오류
function count(v, max, message) {
  const s = text(v).replaceAll(',', '');
  const num = Number(s);
  if (!/^\d+$/.test(s) || num < 1 || num > max) throw new Error(message);
  return num;
}

export function activityCheck(a) {
  if (!ACT_ROLES.includes(a.role)) throw new Error('지부 활동비는 지부장·대의원만 청구할 수 있어요');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(a.date))) throw new Error('활동 일자를 선택해 주세요');
  if (!text(a.place)) throw new Error('활동 장소를 입력해 주세요');
  const people = count(a.people, 999, '참석 인원(조합원만)을 1명에서 999명 사이로 입력해 주세요');
  if (!text(a.content)) throw new Error('활동 내용을 입력해 주세요');
  const amount = count(a.amount, 99999999, '금액을 1원에서 99,999,999원 사이 숫자로 입력해 주세요');
  if (!(a.proofs >= 1) && text(a.typed).length < 10) throw new Error('활동 증빙 사진을 올리거나 타이핑 기록을 10자 이상 입력해 주세요');
  if (!(a.receipts >= 1)) throw new Error('영수증 사진을 1장 이상 올려 주세요');
  return { amount, people };
}
