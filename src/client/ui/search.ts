/** 이름 검색: 글자 일부, 영문 대소문자 무시, 초성만 쳐도 된다 (ㅍㅈ → 판자) */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

/** 한글 음절은 첫 자음으로, 그 밖의 글자는 그대로 바꾼다 */
export function chosung(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out += c >= 0xac00 && c <= 0xd7a3 ? CHO[Math.floor((c - 0xac00) / 588)] : ch;
  }
  return out;
}

const onlyChosung = (q: string): boolean => [...q].every((c) => CHO.includes(c));

export function matches(name: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const n = name.toLowerCase();
  if (n.includes(q)) return true;
  return onlyChosung(q) && chosung(name).replace(/ /g, '').includes(q);
}
