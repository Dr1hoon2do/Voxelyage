import { scene } from '../render/Renderer.js';
import { FX, partPool } from '../render/Fx.js';
import { laneAt, laneProgress, neutralMonsters, outerStruct, projectToLane, structChain } from './Lane.js';
import { allyMinionsNear, foesRect, isFoe, nearestFoe, targetable } from './Queries.js';

/* 월드: 유닛/투사체/대기열 컬렉션(= G.units 등)과 공간 질의, 정리(clear/reap).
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
  /* ---- 라인/정글 헬퍼 (world/Lane.js 위임) ---- */
  laneAt(t) { return laneAt(t); }
  projectToLane(p) { return projectToLane(p); }
  laneProgress(team, p) { return laneProgress(team, p); }
  structChain(team) { return structChain(team); }
  outerStruct(team) { return outerStruct(team); }
  neutralMonsters() { return neutralMonsters(); }
  /* ---- 질의 ---- */
  isFoe(a, b) { return isFoe(a, b); }
  targetable(u) { return targetable(u); }
  nearestFoe(h, maxD, pred) { return nearestFoe(h, maxD, pred); }
  foesRect(h, dx, dz, len, hw, backoff) { return foesRect(h, dx, dz, len, hw, backoff); }
  allyMinionsNear(team, p, r) { return allyMinionsNear(team, p, r); }
  /* ---- 생명주기 ---- */
  clear() {
    const G = this.state;
    for (const u of G.units) { if (u.obj) scene.remove(u.obj); }
    for (const p of G.projs) scene.remove(p.mesh);
    for (const d of FX.decals) scene.remove(d.mesh);
    for (const p of FX.parts) { scene.remove(p.mesh); partPool.push(p); }
    FX.parts.length = 0; FX.decals.length = 0; FX.floaters.length = 0;
    G.units = []; G.heroes = []; G.projs = []; G.queue = []; G.pending = []; G.towers = [[], []]; G.nexus = []; G.inhib = []; G.chain = [[], []]; G.camps = [];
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
