import { G } from '../core/state.js';
import { skMana } from '../units/Hero.js';

/* ======================================================================
   위협(영향력) 지도: 팀 T 관점의 공간 위협. 격자 없이 틱당 한 번 '위협원' 목록을 만들고 (x,z) 질의마다 합산한다
   (정글까지 닿는 임의 좌표, 꺾인 라인에도 성립). 값 = 초당 예상 피해(방어력 0 기준)
   위협원: 적 미니언 사거리(아군 미니언이 가까이 있으면 어그로 분산) · 적 타워(근처 아군 미니언이 있으면 감소) · 적 영웅 도달범위(스킬 준비 반영)
   안전항: 아군 타워 사거리, 아군 미니언 밀집
   ====================================================================== */
export class ThreatMap {
  static reset() { ThreatMap._c = null; }
  static of(team) { return (ThreatMap._c = ThreatMap._c || [new ThreatMap(0), new ThreatMap(1)])[team]; }
  constructor(team) { this.team = team; this.t = -1; this.u = null; this.src = []; this.safe = []; }
  refresh() {
    if (this.t === G.t && this.u === G.units) return this;
    this.t = G.t; this.u = G.units; const team = this.team, src = this.src = [], safe = this.safe = [], mine = [];
    for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team === team) mine.push(u);
    const cnt = (p, r) => { let n = 0; for (const a of mine) if (Math.hypot(a.x - p.x, a.z - p.z) < r) n++; return n; };
    for (const u of G.units) {
      if (u.dead || u.team === team || u.type !== 'minion') continue;
      src.push({ x: u.x, z: u.z, r: u.range + 1.0, w: u.dmg * u.as / (1 + 0.3 * cnt(u, u.range + 2)), soft: 4 });   // 아군이 가까이 있으면 그쪽을 먼저 때린다
    }
    for (const t of G.towers[1 - team]) {
      if (t.dead) continue;
      const n = cnt(t, t.range + 1);
      src.push({ x: t.x, z: t.z, r: t.range + 0.3, w: 110 * (n >= 3 ? 0.35 : n >= 1 ? 0.6 : 1), soft: 0 });   // 타워는 미니언을 먼저 노린다
    }
    let arm = 0, na = 0; for (const e of G.heroes) if (e.team === team && !e.dead) { arm += e.armor; na++; }
    const mult = 100 / (100 + (na ? arm / na : 0));
    for (const e of G.heroes) {
      if (e.dead || e.team === team || e.recall) continue;
      let rdy = 0; for (let i = 0; i < 4; i++) if (e.rank[i] > 0 && e.cd[i] <= 0.5 && e.mp >= skMana(e, i)) rdy++;
      src.push({ x: e.x, z: e.z, r: e.range + 1.0 + (rdy ? 2.0 : 0), w: e.ad * (e.adMul || 1) * e.as * mult + rdy * (45 + e.level * 14) / 3, soft: 1.5 });
    }
    for (const t of G.towers[team]) if (!t.dead) safe.push({ x: t.x, z: t.z, r: t.range, w: 40 });   // 아군 타워가 보호해 준다
    for (const a of mine) safe.push({ x: a.x, z: a.z, r: 2.5, w: 4 });
    return this;
  }
  at(x, z) {
    this.refresh(); let v = 0;
    for (const s of this.src) { const d = Math.hypot(x - s.x, z - s.z); if (d < s.r) v += s.w; else if (d < s.r + s.soft) v += s.w * 0.4; }
    for (const s of this.safe) if (Math.hypot(x - s.x, z - s.z) < s.r) v -= s.w;
    return v > 0 ? v : 0;
  }
}
export function towerThreat(x, z, team, margin = 1) {
  for (const s of G.towers[1 - team]) { if (!s.dead && Math.hypot(x - s.x, z - s.z) < s.range + margin) return s; }
  return null;
}
/** 팀 team 의 영웅이 (x,z)에 서 있을 때 초당 예상 피해(방어력 0 기준) */
export const threatAt = (team, x, z) => ThreatMap.of(team).at(x, z);
