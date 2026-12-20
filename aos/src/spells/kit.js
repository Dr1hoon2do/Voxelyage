import { damage } from '../combat/Combat.js';
import { clampMap } from '../world/Lane.js';

/* ---- 소환사 스펠 상태 로직 (StatusEffects.tick / applyStun 이 부른다) ---- */
/** 점화 화상: u.igT 초 동안 u.igDps 고정 피해 (이펙트 팝업 없음) */
export function igniteTick(u, dt) {
  u.igT -= dt;
  if (u.igSrc && !u.igSrc.dead) damage(u.igSrc, u, u.igDps * dt, { pure: true, fx: 1, quiet: 1 });
  else damage(null, u, u.igDps * dt, { pure: true, fx: 1, quiet: 1 });
}
/** 군중제어 제거(기절/공중/속박/침묵/둔화/점액 중첩/끌려감). 보호막·이동속도 버프는 건드리지 않는다 */
export function cleanseCC(u) {
  u.stunT = 0; u.airDur = 0; u.airY = 0; u.rootT = 0; u.silT = 0; u.slows.length = 0; u.fslowT = 0; u.fslow = 0; u.pull = null; u.sl = 0; u.slSrc = null; u.slDec = 0;
}
/** 점멸 도착점: 방향으로 최대 dist 만큼 0.3 간격으로 전진, 벽(장애물/구조물/통행 불가 칸)을 만나면 그 앞에서 멈춘다. 맵 밖은 clampMap */
export function blinkPoint(h, dx, dz, dist) {
  const G = h.game.state, map = h.game.map; let x = h.x, z = h.z;
  for (let d = 0.3; d <= dist + 1e-6; d += 0.3) {
    const nx = h.x + dx * d, nz = h.z + dz * d;
    if (G.obstacles.some((o) => Math.hypot(nx - o.x, nz - o.z) < o.r + h.r * 0.6)) break;
    if (G.units.some((s) => s.structure && !s.dead && Math.hypot(nx - s.x, nz - s.z) < s.r + h.r)) break;
    if (!map.walkable(nx, nz)) break;
    x = nx; z = nz;
  }
  const p = clampMap({ x, z }, 2.5); return { x: p.x, z: p.z };
}
