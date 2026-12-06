/**
 * 허기·갈증을 화면에 보이는 단계(0~4칸)로 바꾼다. 규칙에는 영향이 없고 표시만 정한다.
 *
 * 디버프가 시작되는 지점(config.survival.lowBelow)을 100, 가득 찬 상태를 200으로 보고 환산한다:
 * 140 이상 정상(0칸) / 100~140 1칸(곧 디버프) / 50~100 2칸 / 0 초과~50 3칸 / 0 이면 4칸.
 */
export function needScore(v: number, lowBelow: number): number {
  const x = Math.max(0, Math.min(1, v));
  return x < lowBelow ? (x / lowBelow) * 100 : 100 + ((x - lowBelow) / (1 - lowBelow)) * 100;
}

export function needLevel(v: number, lowBelow: number): 0 | 1 | 2 | 3 | 4 {
  if (v <= 0) return 4;
  const s = needScore(v, lowBelow);
  return s < 50 ? 3 : s < 100 ? 2 : s < 140 ? 1 : 0;
}
