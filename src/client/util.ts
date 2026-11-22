/** 클라이언트 공용 작은 함수들 */

/** 남은 시간(초)을 사람이 읽는 말로 */
export function fmtTime(s: number): string {
  if (!Number.isFinite(s) || s > 36000) return '사실상 불가능';
  if (s < 90) return `${Math.ceil(s)}초`;
  if (s < 5400) return `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초`;
  return `${Math.floor(s / 3600)}시간 ${Math.round((s % 3600) / 60)}분`;
}

/** 입력 문자열 → 시드 정수. 비우면 무작위, 숫자면 그 숫자, 글자면 해시 */
export function seedFromText(text: string): number {
  const t = text.trim();
  if (!t) return (Math.random() * 4294967296) | 0;
  if (/^-?\d{1,10}$/.test(t)) return Number(t) | 0;
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(31, h) + t.charCodeAt(i)) | 0;
  return h;
}
