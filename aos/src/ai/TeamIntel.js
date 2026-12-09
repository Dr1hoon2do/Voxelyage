import { G } from '../core/state.js';
import { laneProg, openStructs, outerStruct } from '../world/Lane.js';

/* ======================================================================
   팀 정보(TeamIntel): 팀 단위로 틱당 한 번 계산하는 공유 관측 (웨이브·구조물·영웅 부재·교착 타이머).
   모든 라인 좌표는 팀 관점 진행 거리 laneProg(team,p) (0=내 쪽 라인 끝 .. LANE_LEN=적 쪽 끝) 로 다룬다 (x*dir 가정 없음).
   W 필드: aN eN(미니언 수) aFront(아군 선두 진행) eFront(적 선두 = 가장 작은 진행) aHp eHp(체력 가중 규모, 시즈 2.5)
           oTw/oP(내 가장 바깥 구조물/진행) eTw/eP(적 가장 바깥 구조물/진행) eNear aNear(내 구조물 앞 oP+9 안의 적/아군) eNear14 aNear14(oP+14)
           aAtE(적 구조물 사거리 안 아군 수 = 웨이브가 박힘) crashed(≥3) eta(적 선두 도착까지 초) sieged{q,n}(적 미니언이 가장 많이 붙은 내 구조물)
   ====================================================================== */
export class TeamIntel {
  static reset() { TeamIntel._c = null; }   // newGame: 팀 단위 누적값(교착 타이머 등)을 이전 게임에서 끌고 오지 않는다
  static of(team) { return (TeamIntel._c = TeamIntel._c || [new TeamIntel(0), new TeamIntel(1)])[team]; }
  constructor(team) { this.team = team; this.t = -1; this.u = null; this.W = null; this.hpSum = 1e9; this.lastHitT = 0; }
  refresh() {
    if (this.t === G.t && this.u === G.units) return this;
    this.t = G.t; this.u = G.units;
    if (G.arena) {   // 아레나: 구조물/웨이브 없음 → 영웅 목록만 채우고 나머지는 비어 있는 값
      this.W = { aN: 0, eN: 0, aHp: 0, eHp: 0, aFront: null, eFront: null, oTw: null, eTw: null, oP: 0, eP: 0, eNear: 0, aNear: 0, eNear14: 0, aNear14: 0, aAtE: 0, eAtE: 0, sieged: null, adv: 0, crashed: false, eta: 99 };
      this.foes = []; this.allies = []; for (const e of G.heroes) if (!e.dead) (e.team === this.team ? this.allies : this.foes).push(e);
      this.foeDownT = 0; this.stale = 0; this.open = []; this.target = null; return this;
    }
    const t = this.team, oTw = outerStruct(t), eTw = outerStruct(1 - t), oP = laneProg(t, oTw), eP = laneProg(t, eTw);
    const W = this.W = { aN: 0, eN: 0, aHp: 0, eHp: 0, aFront: null, eFront: null, oTw, eTw, oP, eP, eNear: 0, aNear: 0, eNear14: 0, aNear14: 0, aAtE: 0, eAtE: 0, sieged: null };
    const cnt = new Map();
    for (const u of G.units) {
      if (u.dead || u.type !== 'minion') continue;
      const p = laneProg(t, u), v = (u.siege ? 2.5 : 1) * u.hp / u.maxhp;
      if (u.team === t) {
        W.aN++; W.aHp += v; if (W.aFront === null || p > W.aFront) W.aFront = p;
        if (p < oP + 9) W.aNear++; if (p < oP + 14) W.aNear14++; if (Math.hypot(u.x - eTw.x, u.z - eTw.z) < eTw.range + 1) W.aAtE++;
      } else {
        W.eN++; W.eHp += v; if (W.eFront === null || p < W.eFront) W.eFront = p;
        if (p < oP + 9) W.eNear++; if (p < oP + 14) W.eNear14++; if (Math.hypot(u.x - oTw.x, u.z - oTw.z) < oTw.range + 1) W.eAtE++;
        for (const q of G.chain[t]) if (!q.dead && Math.hypot(u.x - q.x, u.z - q.z) < q.range + 2) cnt.set(q, (cnt.get(q) || 0) + 1);
      }
    }
    let bn = 0; for (const [q, n] of cnt) if (n > bn) { bn = n; W.sieged = { q, n }; }
    W.adv = W.aHp - W.eHp; W.crashed = W.aAtE >= 3; W.eta = W.eFront === null ? 99 : Math.max(0, W.eFront - oP) / 3.1;
    // 적 영웅 부재 시간(초): 살아 있는 적이 있으면 0, 모두 죽었으면 가장 빠른 부활까지 + 라인 복귀 7초
    let down = 1e9; this.foes = []; this.allies = [];
    for (const e of G.heroes) { if (e.team === t) { if (!e.dead) this.allies.push(e); continue; } if (!e.dead) this.foes.push(e); else down = Math.min(down, Math.max(0, e.respawn) + 7); }
    this.foeDownT = this.foes.length || down === 1e9 ? 0 : down;
    // 교착 타이머: 적 구조물 체력 합이 줄어든 마지막 시각 (내 팀이 마지막으로 압박한 때)
    let hp = 0; for (const q of G.chain[1 - t]) hp += q.dead ? 0 : q.hp;
    if (hp < this.hpSum - 1 || this.lastHitT > G.t) this.lastHitT = G.t; this.hpSum = hp;
    this.stale = G.t - this.lastHitT;
    this.open = openStructs(1 - t); this.target = this.open.find((q) => q.type !== 'inhib') || this.open[0] || null;   // 지금 부술 구조물 (부활한 억제기보다 쌍둥이/넥서스 우선)
    return this;
  }
}
