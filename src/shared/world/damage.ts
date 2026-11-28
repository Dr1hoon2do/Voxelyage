/**
 * 피해 계산 (순수 함수). 블록과 도구가 입는 모든 피해가 이 한 곳을 지난다.
 *
 * 계산 순서: 강도(비율 감소) → 경도(고정 감소) → 체력에서 깎임.
 *   강도 x:  피해 × 10 / (10 + x)        x 가 클수록 덜 다친다. x 는 STRENGTH_FLOOR 아래로 내려가지 않는다 (최대 10배 피해)
 *   경도 h:  max(피해 - h, 0)            h 이하의 피해는 0 이 된다
 * 구조물(선박·잔해)은 강도가 STRUCTURE_STRENGTH 만큼 낮아진다 (-5 → 피해 2배).
 */
export const STRENGTH_FLOOR = -9;
export const STRUCTURE_STRENGTH = -5;

/** 강도에 구조물 보정을 더하고 하한을 적용한 값 */
export function effectiveStrength(strength: number, structure = false): number {
  return Math.max(STRENGTH_FLOOR, strength + (structure ? STRUCTURE_STRENGTH : 0));
}

/** 원래 피해 → 실제로 체력에서 깎이는 피해 */
export function reduceDamage(raw: number, strength: number, hardness: number, structure = false): number {
  if (raw <= 0) return 0;
  const afterStrength = (raw * 10) / (10 + effectiveStrength(strength, structure));
  return Math.max(afterStrength - hardness, 0);
}
