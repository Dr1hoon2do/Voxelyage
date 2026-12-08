import { ref } from '../core/state.js';

/* 공간 질의의 함수형 호환 API (영웅 스킬/AI 모듈용). 실제 구현은 World 의 메서드. */
const W = () => ref.game.world;
export const isFoe = (a, b) => a.team !== b.team;
export const targetable = (u) => !u.dead && !u.protected && !u.invis;
export const foesRect = (h, dx, dz, len, hw, backoff) => W().foesRect(h, dx, dz, len, hw, backoff);
export const nearestFoe = (h, maxD, pred) => W().nearestFoe(h, maxD, pred);
export const allyMinionsNear = (team, p, r) => W().allyMinionsNear(team, p, r);
