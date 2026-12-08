import { G } from '../core/state.js';
import { clamp } from '../util/math.js';
import { skMana } from '../units/Hero.js';
import { baseX } from '../util/constants.js';

export function towerThreat(x, z, team, margin = 1) {
  for (const s of G.towers[1 - team]) { if (!s.dead && Math.hypot(x - s.x, z - s.z) < s.range + margin) return s; }
  return null;
}
/* ---- 위협(영향력) 지도: 팀 T 관점의 공간 위협 격자. 틱당 팀당 1회만 계산(G.t 캐시). x 간격 1.0, z 5행
   cell = 적 미니언 사거리(아군 미니언이 가까이 있으면 어그로 분산으로 감소) + 적 타워(근처 아군 미니언이 있으면 감소) + 적 영웅 도달범위(스킬 준비 반영)
          - 안전항(아군 타워 사거리, 아군 미니언 밀집). 값 = 초당 예상 피해(방어력 0 기준, 영웅 방어력은 질의 시 보정하지 않음) ---- */
export const TM_NX = 133, TM_NZ = 5, TM_Z0 = -6.4, TM_DZ = 3.2, _tm = [null, null];
export const tmX = (x) => clamp(Math.round(x) + 66, 0, TM_NX - 1), tmZ = (z) => clamp(Math.round((z - TM_Z0) / TM_DZ), 0, TM_NZ - 1);
export function threatMap(team) {
  let c = _tm[team];
  if (c && c.t === G.t && c.u === G.units) return c;
  if (!c) c = _tm[team] = { g: new Float32Array(TM_NX * TM_NZ) };
  c.t = G.t; c.u = G.units; const g = c.g; g.fill(0);
  const splat = (x, z, rr, w, soft) => {   // rr 안은 w, soft 거리까지 w*0.4 (곧 도착할 적)
    const R = rr + soft, i0 = tmX(x - R), i1 = tmX(x + R);
    for (let i = i0; i <= i1; i++) for (let j = 0; j < TM_NZ; j++) {
      const d = Math.hypot(i - 66 - x, TM_Z0 + j * TM_DZ - z); if (d < rr) g[i * TM_NZ + j] += w; else if (d < R) g[i * TM_NZ + j] += w * 0.4;
    }
  };
  const mine = [];
  for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team === team) mine.push(u);
  for (const u of G.units) {
    if (u.dead || u.team === team || u.type !== 'minion') continue;
    let n = 0; for (const a of mine) if (Math.hypot(a.x - u.x, a.z - u.z) < u.range + 2) n++;
    splat(u.x, u.z, u.range + 1.0, u.dmg * u.as / (1 + 0.3 * n), 4);   // 아군이 가까이 있으면 그쪽을 먼저 때린다
  }
  for (const t of G.towers[1 - team]) {
    if (t.dead) continue;
    let n = 0; for (const a of mine) if (Math.hypot(a.x - t.x, a.z - t.z) < t.range + 1) n++;
    splat(t.x, t.z, t.range + 0.3, 110 * (n >= 3 ? 0.35 : n >= 1 ? 0.6 : 1), 0);   // 타워는 미니언을 먼저 노린다
  }
  let arm = 0, na = 0; for (const e of G.heroes) if (e.team === team && !e.dead) { arm += e.armor; na++; }
  const mult = 100 / (100 + (na ? arm / na : 0));
  for (const e of G.heroes) {
    if (e.dead || e.team === team || e.recall) continue;
    let rdy = 0; for (let i = 0; i < 4; i++) if (e.rank[i] > 0 && e.cd[i] <= 0.5 && e.mp >= skMana(e, i)) rdy++;
    splat(e.x, e.z, e.range + 1.0 + (rdy ? 2.0 : 0), e.ad * (e.adMul || 1) * e.as * mult + rdy * (45 + e.level * 14) / 3, 1.5);
  }
  for (const t of G.towers[team]) if (!t.dead) splat(t.x, t.z, t.range, -40, 0);   // 안전항: 아군 타워가 보호해 준다
  for (const a of mine) splat(a.x, a.z, 2.5, -4, 0);
  for (let k = 0; k < g.length; k++) if (g[k] < 0) g[k] = 0;
  return c;
}
/** 팀 team 의 영웅이 (x,z)에 서 있을 때 초당 예상 피해(방어력 0 기준) */
export const threatAt = (team, x, z) => threatMap(team).g[tmX(x) * TM_NZ + tmZ(z)];
/** (fromX,fromZ) 반경 maxDist 안에서 위협이 가장 낮은 칸. toX 가 있으면 그쪽(예: 아군 기지)으로 후퇴하는 칸만. 이동 거리에도 약한 비용 */
export function safestPoint(team, h, fromX, fromZ, maxDist, toX) {
  const g = threatMap(team).g; let bx = fromX, bz = fromZ, bc = g[tmX(fromX) * TM_NZ + tmZ(fromZ)] - 3;   // 현 위치에 약한 우대(들락날락 방지)
  for (let x = Math.round(fromX - maxDist); x <= fromX + maxDist; x++) for (let j = 0; j < TM_NZ; j++) {
    const z = TM_Z0 + j * TM_DZ, d = Math.hypot(x - fromX, z - fromZ); if (d > maxDist) continue;
    if (toX !== undefined && Math.abs(x - toX) > Math.abs(fromX - toX) + 0.5) continue;
    const cc = g[tmX(x) * TM_NZ + j] + d * 2; if (cc < bc) { bc = cc; bx = x; bz = z; }
  }
  return { x: bx, z: bz };
}
export const retreatPoint = (team, h, fromX, fromZ) => safestPoint(team, h, fromX, fromZ, 9, baseX(team));
/* 막타 판단: 아군 미니언의 투사체·근접 DPS를 감안해 '내 공격이 닿을 때 체력'을 예측한다 */
