/** 클라이언트 공용 작은 함수들 */

/** 입력 문자열 → 시드 정수. 비우면 무작위, 숫자면 그 숫자, 글자면 해시 */
export function seedFromText(text: string): number {
  const t = text.trim();
  if (!t) return (Math.random() * 4294967296) | 0;
  if (/^-?\d{1,10}$/.test(t)) return Number(t) | 0;
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(31, h) + t.charCodeAt(i)) | 0;
  return h;
}
