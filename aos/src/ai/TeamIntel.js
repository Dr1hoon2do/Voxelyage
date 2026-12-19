import { G } from '../core/state.js';
import { gridOf } from '../world/MapGrid.js';

/* ======================================================================
   팀 정보(TeamIntel): 팀 단위로 틱당 한 번 계산하는 공유 관측 (웨이브·구조물·영웅 부재·교착 타이머).
   모든 라인 좌표는 팀 관점 진행 거리 laneProg(team,p,li) (0=내 쪽 라인 끝 .. 라인 길이=적 쪽 끝) 로 다룬다 (x*dir 가정 없음).
   3라인 맵: 영웅/영웅 목록/부재 시간은 팀 공유, 웨이브(W)·구조물 목표(target/open)·교착 타이머(stale)는 라인별 → TeamIntel.of(team).view(li) (영웅은 자기 라인 뷰만 본다).
   W 필드: aN eN(미니언 수) aFront(아군 선두 진행) eFront(적 선두 = 가장 작은 진행) aHp eHp(체력 가중 규모, 시즈 2.5)
           oTw/oP(내 가장 바깥 구조물/진행) eTw/eP(적 가장 바깥 구조물/진행) eNear aNear(내 구조물 앞 oP+9 안의 적/아군) eNear14 aNear14(oP+14)
           aAtE(적 구조물 사거리 안 아군 수 = 웨이브가 박힘) crashed(≥3) eta(적 선두 도착까지 초) sieged{q,n}(적 미니언이 가장 많이 붙은 내 구조물)
   ====================================================================== */
export class TeamIntel {
  static reset() { TeamIntel._c = null; }   // newGame: 팀 단위 누적값(교착 타이머 등)을 이전 게임에서 끌고 오지 않는다
  static of(team) { return (TeamIntel._c = TeamIntel._c || [new TeamIntel(0), new TeamIntel(1)])[team]; }
  constructor(team) { this.team = team; this.t = -1; this.u = null; this.vs = []; }
  /** 팀 공유 부분: 영웅 목록, 적 영웅 부재 시간 */
  refresh() {
    if (this.t === G.t && this.u === G.units) return this;
    this.t = G.t; this.u = G.units; const t = this.team;
    // 적 영웅 부재 시간(초): 살아 있는 적이 있으면 0, 모두 죽었으면 가장 빠른 부활까지 + 라인 복귀 7초
    let down = 1e9; this.foes = []; this.allies = [];
    for (const e of G.heroes) { if (e.team === t) { if (!e.dead) this.allies.push(e); continue; } if (!e.dead) this.foes.push(e); else down = Math.min(down, Math.max(0, e.respawn) + 7); }
    this.foeDownT = this.foes.length || down === 1e9 ? 0 : down;
    return this;
  }
  /** 라인 li 의 뷰(팀 공유 필드를 상속 + 그 라인의 W/open/target/stale). 틱당 라인마다 한 번 계산 */
  view(li = 1) {
    this.refresh();
    const v = this.vs[li] || (this.vs[li] = Object.assign(Object.create(this), { t: -1, u: null, hpSum: 1e9, lastHitT: 0 }));
    if (v.t === G.t && v.u === G.units) return v;
    v.t = G.t; v.u = G.units;
    const t = this.team, map = gridOf().forLane(li), oTw = map.outer(t), eTw = map.outer(1 - t), oP = oTw ? map.prog(t, oTw) : 0, eP = eTw ? map.prog(t, eTw) : 0;   // 구조물이 없는 맵: null/0 (웨이브·공성 값은 비어 있다)
    const W = v.W = { aN: 0, eN: 0, aHp: 0, eHp: 0, aFront: null, eFront: null, oTw, eTw, oP, eP, eNear: 0, aNear: 0, eNear14: 0, aNear14: 0, aAtE: 0, eAtE: 0, sieged: null };
    const cnt = new Map(), chain = map.chain(t);
    for (const u of G.units) {
      if (u.dead || u.type !== 'minion' || (map.has.lane && u.li !== li)) continue;
      const p = map.prog(t, u), q0 = u.siege ? 2.5 : 1, vv = q0 * u.hp / u.maxhp;
      if (u.team === t) {
        W.aN++; W.aHp += vv; if (W.aFront === null || p > W.aFront) W.aFront = p;
        if (p < oP + 9) W.aNear++; if (p < oP + 14) W.aNear14++; if (eTw && Math.hypot(u.x - eTw.x, u.z - eTw.z) < eTw.range + 1) W.aAtE++;
      } else {
        W.eN++; W.eHp += vv; if (W.eFront === null || p < W.eFront) W.eFront = p;
        if (p < oP + 9) W.eNear++; if (p < oP + 14) W.eNear14++; if (oTw && Math.hypot(u.x - oTw.x, u.z - oTw.z) < oTw.range + 1) W.eAtE++;
        for (const q of chain) if (!q.dead && Math.hypot(u.x - q.x, u.z - q.z) < q.range + 2) cnt.set(q, (cnt.get(q) || 0) + 1);
      }
    }
    let bn = 0; for (const [q, n] of cnt) if (n > bn) { bn = n; W.sieged = { q, n }; }
    W.adv = W.aHp - W.eHp; W.crashed = W.aAtE >= 3; W.eta = W.eFront === null ? 99 : Math.max(0, W.eFront - oP) / 3.1;
    // 교착 타이머: 이 라인에서 적 구조물 체력 합이 줄어든 마지막 시각 (내 팀이 마지막으로 압박한 때)
    let hp = 0; for (const q of map.chain(1 - t)) hp += q.dead ? 0 : q.hp;
    if (hp < v.hpSum - 1 || v.lastHitT > G.t) v.lastHitT = G.t; v.hpSum = hp;
    v.stale = map.has.structures ? G.t - v.lastHitT : 0;
    v.open = map.openStructs(1 - t); v.target = v.open.find((q) => q.type !== 'inhib') || v.open[0] || null;   // 지금 부술 구조물 (부활한 억제기보다 쌍둥이/넥서스 우선)
    return v;
  }
}
