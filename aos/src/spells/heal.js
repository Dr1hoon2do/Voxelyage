import { G } from '../core/state.js';

/** 치유 감소(점화 등): 받는 모든 체력 회복(회복 스킬/재생/흡혈/아이템)에 곱한다. u.grvT = 끝나는 시각, u.grvAmt = 감소율 */
export const healMul = (u) => (u.grvT > G.t ? 1 - (u.grvAmt || 0.4) : 1);
