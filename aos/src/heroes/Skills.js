import { BLUE, FOUNTAIN_R, baseX } from '../util/constants.js';

/* ---- 영웅 스킬/귀환의 함수형 호환 API ----
   실제 구현은 Hero 클래스 메서드(canCast / castSkill / startRecall / cancelRecall). 영웅 킷·AI·UI 모듈은 아래 함수로 부른다. */
export const canCast = (h, i) => h.canCast(i);
export const castSkill = (h, i, dx, dz, power, fire) => h.castSkill(i, dx, dz, power, fire);
export const startRecall = (h) => h.startRecall();
export const cancelRecall = (h) => { if (h.recall) { h.recall = null; } };
export const inFountain = (u, team, r = FOUNTAIN_R - 0.5) => Math.hypot(u.x - (baseX(team) + (team === BLUE ? 2 : -2)), u.z) < r;
