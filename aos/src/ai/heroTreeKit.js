import { FAIL, OK } from './bt.js';
import { canCast, castSkill } from '../heroes/Skills.js';
import { rnd } from '../util/math.js';
import { G } from '../core/state.js';

/* ------------------------------ 영웅별 행동 트리 ------------------------------
   HERO_DEFS[k].tree = { override, skills, push, escape }  (각각 (s)=>OK|FAIL|RUN)
   읽는 블랙보드: s.h s.B s.dir s.foe s.fd s.fp s.has s.hpP s.hpAbs s.danger s.underTower s.pushStance
                  s.roll s.dx s.dz s.ang s.missileLive  /  쓰는 필드: s.ignoreFoe (Harin 오버라이드) */
export const NEVER = () => FAIL;
// 스킬 k를 쓸 수 있고 조건 cond(s)가 참이면 시전한다. args(s) → [dx,dz,power,...] (없으면 인자 없이 시전)
export const CastIf = (k, cond, args, after) => (s) => {
  if (!canCast(s.h, k) || (cond && !cond(s))) return FAIL;
  castSkill(s.h, k, ...(args ? args(s) : [])); if (after) after(s); return OK;
};
export const AIM = (pw) => (s) => [s.dx, s.dz, pw === undefined ? 1 : typeof pw === 'function' ? pw(s) : pw];
export const BACK = (pw) => (s) => [-s.dx, -s.dz, pw === undefined ? 1 : pw];
// 투척(포물선) 조준: 적의 이동을 비행시간(거리/11)만큼 앞질러 겨냥, 난이도별 리드/오차 적용. [dx,dz,power]
export const AIMLOB = (s) => {
  const f = s.foe, h = s.h, t = s.fd / 11 * s.D.lead, px = f.x + (f.vx || 0) * t, pz = f.z + (f.vz || 0) * t, d = Math.hypot(px - h.x, pz - h.z) || 1;
  const a = Math.atan2(px - h.x, pz - h.z) + rnd(-s.D.aimErr, s.D.aimErr); return [Math.sin(a), Math.cos(a), Math.min(1, d / 8)];
};
// 구석이면 뒤가 아니라 중앙 쪽 옆으로 도약해 근접의 몸통 박치기를 피한다
export const PEEL = (s) => { if (!s.cornered) return [-s.dx, -s.dz, 1]; const sg = (-s.dz * -s.h.z) >= 0 ? 1 : -1; return [-s.dz * sg, s.dx * sg, 1]; };
export const wavePack = (h, r) => {   // 사거리(8) 안의 적 미니언 중 r 반경에 가장 많이 몰린 지점 → {u, n}
  let best = null, bn = 0;
  for (const u of G.units) { if (u.dead || u.team === h.team || u.type !== 'minion' || Math.hypot(u.x - h.x, u.z - h.z) > 8) continue;
    let n = 0; for (const v of G.units) if (!v.dead && v.team === u.team && v.type === 'minion' && Math.hypot(v.x - u.x, v.z - u.z) < r) n++;
    if (n > bn) { bn = n; best = u; } }
  return { u: best, n: bn };
};
