import { scene } from '../render/Renderer.js';
import { FX, partPool } from '../render/Fx.js';
import { laneAt, laneProgress, projectToLane } from './Lane.js';
import { dist, rnd } from '../util/math.js';
import { boundsClamp, clampUnit } from '../units/Unit.js';

/* 월드: 유닛/투사체/대기열 컬렉션(= state.units 등)과 공간 질의, 정리(clear/reap), 유닛 분리/충돌.
   컬렉션 자체는 Game.state(G) 에 있고(툴/테스트가 G 를 직접 읽는다) World 는 그 위의 질의·생명주기 담당.
   시뮬레이션 시스템으로도 등록되어 매 틱 마지막에 죽은 미니언을 치운다(reap). */
export class World {
  constructor(state) { this.state = state; }
  get units() { return this.state.units; }
  get heroes() { return this.state.heroes; }
  get towers() { return this.state.towers; }
  get nexus() { return this.state.nexus; }
  get inhib() { return this.state.inhib; }
  get camps() { return this.state.camps; }
  /* ---- 라인/정글 헬퍼 ---- */
  laneAt(t, li) { return laneAt(t, li); }
  projectToLane(p, li) { return projectToLane(p, li); }
  laneProgress(team, p, li) { return laneProgress(team, p, li); }
  /** 팀 구조물을 파괴 순서대로: [t1,t2,t3,inhib,twinA,twinB,nexus] (죽은 것 포함) */
  structChain(team, li = 1) { return this.state.chains[team][li]; }
  /** 팀의 라인 li 에서 살아 있는 가장 바깥(적이 처음 만나는) 포탑/넥서스 (억제기 제외) */
  outerStruct(team, li = 1) { return this.state.chains[team][li].find((s) => !s.dead && s.type !== 'inhib') || this.state.nexus[team]; }
  /** 지금 공격 가능한(보호 해제된) 팀 구조물들 (라인 li 의 사슬 + 공용 기지 구조물) */
  openStructs(team, li = 1) { return this.state.chains[team][li].filter((s) => !s.dead && !s.protected); }
  campList() { return this.state.camps || []; }
  neutralMonsters() { return this.state.units.filter((u) => u.type === 'monster' && !u.dead); }
  monstersNear(x, z, r) { return this.state.units.filter((u) => u.type === 'monster' && !u.dead && Math.hypot(u.x - x, u.z - z) < r); }
  /* ---- 질의 ---- */
  isFoe(a, b) { return a.team !== b.team; }
  targetable(u) { return !u.dead && !u.protected && !u.invis; }
  foesRect(h, dx, dz, len, hw, backoff = 0.4) {
    const out = [];
    for (const u of this.state.units) {
      if (u.dead || u.team === h.team || u.structure || !this.targetable(u)) continue;
      const rx = u.x - h.x, rz = u.z - h.z, along = rx * dx + rz * dz, perp = Math.abs(rx * -dz + rz * dx);
      if (along > -backoff && along < len + u.r * 0.5 && perp < hw + u.r * 0.6) out.push({ u, along });
    }
    return out;
  }
  nearestFoe(h, maxD, pred) {
    let best = null, bd = maxD;
    for (const u of this.state.units) { if (u.team === h.team || !this.targetable(u) || (pred && !pred(u))) continue; const d = dist(h, u) - u.r * 0.5; if (d < bd) { bd = d; best = u; } }
    return best;
  }
  allyMinionsNear(team, p, r) { let n = 0; for (const u of this.state.units) if (!u.dead && u.type === 'minion' && u.team === team && Math.hypot(u.x - p.x, u.z - p.z) < r) n++; return n; }
  /* ---- 겹침 해소 / 경계 ---- */
  /* 정글 장애물(바위/나무 둥치): 영웅만 밀려난다 */
  pushOutObstacles(a) { for (const o of this.state.obstacles) { const dx = a.x - o.x, dz = a.z - o.z, d = Math.hypot(dx, dz), rr = o.r + a.r * 0.6; if (d < rr) { if (d > 1e-4) { a.x = o.x + dx / d * rr; a.z = o.z + dz / d * rr; } else a.x += rr; } } }
  separate() {
    const us = this.state.units;
    for (let i = 0; i < us.length; i++) {
      const a = us[i]; if (a.dead || a.structure) continue;
      for (let j = i + 1; j < us.length; j++) {
        const b = us[j]; if (b.dead || b.structure) continue;
        const dx = b.x - a.x, dz = b.z - a.z, rr = a.r + b.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-6) { if (d2 < 1e-6) { a.x += rnd(-0.01, 0.01); } continue; }
        if (a.dash || b.dash || a.ghostT > this.state.t || b.ghostT > this.state.t) continue;   // 유체화: 유닛 충돌 무시
        const d = Math.sqrt(d2), ov = (rr - d), ma = a.type === 'hero' ? 3 : 1, mb = b.type === 'hero' ? 3 : 1, k = ov / (ma + mb);
        a.x -= dx / d * k * mb; a.z -= dz / d * k * mb; b.x += dx / d * k * ma; b.z += dz / d * k * ma;
      }
      for (const s of us) { if (!s.structure || s.dead) continue; const dx = a.x - s.x, dz = a.z - s.z, d = Math.hypot(dx, dz), rr = s.r + a.r; if (d < rr && d > 1e-4) { a.x = s.x + dx / d * rr; a.z = s.z + dz / d * rr; } }
      if (a.type === 'hero') { this.pushOutObstacles(a); boundsClamp(a); if (a.anchor) { a.x = a.anchor.x; a.z = a.anchor.z; } } else clampUnit(a);   // anchor = 허수아비(밀리지 않는다)
    }
  }
  /* ---- 생명주기 ---- */
  clear() {
    const G = this.state;
    for (const u of G.units) { if (u.obj) scene.remove(u.obj); }
    for (const p of G.projs) scene.remove(p.mesh);
    for (const d of FX.decals) scene.remove(d.mesh);
    for (const p of FX.parts) { scene.remove(p.mesh); partPool.push(p); }
    FX.parts.length = 0; FX.decals.length = 0; FX.floaters.length = 0;
    G.units = []; G.heroes = []; G.projs = []; G.queue = []; G.pending = []; G.towers = [[], []]; G.nexus = []; G.inhib = []; G.inhibs = [[], []]; G.chain = [[], []]; G.chains = [[], []]; G.camps = [];
  }
  /* 시스템 인터페이스: 죽은 지 1.1초 지난 미니언 제거 */
  update() {
    const G = this.state;
    for (let i = G.units.length - 1; i >= 0; i--) {
      const u = G.units[i];
      if (u.type === 'minion' && u.dead && u.deadT > 1.1) { scene.remove(u.obj); G.units.splice(i, 1); }
    }
  }
}
