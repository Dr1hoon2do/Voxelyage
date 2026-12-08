import { clamp, rnd } from '../util/math.js';
import { HALF_W } from '../util/constants.js';
import { clampMap } from '../world/Lane.js';
import { G } from '../core/state.js';

let uid = 0;
export const resetUid = () => { uid = 0; };   // newGame 마다 id 카운터 초기화 (게임 간 상태 누수 방지)
export function mkUnit(o) {
  return Object.assign({
    id: ++uid, x: 0, z: 0, vx: 0, vz: 0, r: 0.6, hp: 1, maxhp: 1, armor: 0, mr: 0, dead: false, deadT: 0, face: 0, atkCd: 0, act: 0, shield: 0, shieldT: 0,
    slows: [], msb: [], rootT: 0, sl: 0, slT: -99, slDec: 0, slSrc: null, fslow: 0, fslowT: 0, fsrc: null, silT: 0, att: null, link: null, stunT: 0, airDur: 0, airY: 0, pull: null, dr: 0, drT: 0, asbT: 0, asbAmt: 0, adMul: 1, lastDealT: -99, spd: 0, lastDmgT: -99, lastHeroHitT: -99, lastHeroAtk: null, protected: false, obj: null, h: 1.5,
  }, o);
}
/* ---- 영웅 갱신 ---- */
/* 영웅/몬스터: 마름모 플레이 영역(정글 포함) 안 어디든 이동. 미니언은 라인 폭 안으로만 */
export function boundsClamp(u) { clampMap(u); }
export function clampUnit(u) { if (u.type === 'minion') u.z = clamp(u.z, -HALF_W, HALF_W); else clampMap(u); }
/* 정글 장애물(바위/나무 둥치): 영웅만 밀려난다 */
function pushOutObstacles(a) { for (const o of G.obstacles) { const dx = a.x - o.x, dz = a.z - o.z, d = Math.hypot(dx, dz), rr = o.r + a.r * 0.6; if (d < rr) { if (d > 1e-4) { a.x = o.x + dx / d * rr; a.z = o.z + dz / d * rr; } else a.x += rr; } } }
export function separate(dt) {
  const us = G.units;
  for (let i = 0; i < us.length; i++) {
    const a = us[i]; if (a.dead || a.structure) continue;
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j]; if (b.dead || b.structure) continue;
      const dx = b.x - a.x, dz = b.z - a.z, rr = a.r + b.r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-6) { if (d2 < 1e-6) { a.x += rnd(-0.01, 0.01); } continue; }
      if (a.dash || b.dash) continue;
      const d = Math.sqrt(d2), ov = (rr - d), ma = a.type === 'hero' ? 3 : 1, mb = b.type === 'hero' ? 3 : 1, k = ov / (ma + mb);
      a.x -= dx / d * k * mb; a.z -= dz / d * k * mb; b.x += dx / d * k * ma; b.z += dz / d * k * ma;
    }
    for (const s of us) { if (!s.structure || s.dead) continue; const dx = a.x - s.x, dz = a.z - s.z, d = Math.hypot(dx, dz), rr = s.r + a.r; if (d < rr && d > 1e-4) { a.x = s.x + dx / d * rr; a.z = s.z + dz / d * rr; } }
    if (a.type === 'hero') { pushOutObstacles(a); boundsClamp(a); } else clampUnit(a);
  }
}

