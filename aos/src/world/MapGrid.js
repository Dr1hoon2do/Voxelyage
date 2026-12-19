import { ref } from '../core/state.js';
import { BLUE, FOUNTAIN_R, HALF_W, RIVER_HALF, baseX } from '../util/constants.js';
import { LANE_LEN, clampMap, laneProg, lanePoint, projectToLane } from './Lane.js';
import { ThreatMap } from '../ai/ThreatMap.js';

/* ======================================================================
   MapGrid: 맵을 격자 셀(CS=2)로 나눠 데이터 레이어로 들고 있다. 봇 AI 는 지형/구조물/정글을 여기(s.map)로만 묻는다.
   맵/모드 = MAP_SPECS 의 데이터 한 줄 (경기장은 빈 원, 협곡은 라인+정글+구조물). 새 모드 = 스펙 추가 + GoalPolicy 하나.
   정적 레이어 (bake: 게임 시작 때 한 번): walk(통행) cost(이동 비용) zone(구역 태그 Z) lt/loff(라인 진행/측면 오프셋) camp(캠프 id) fnt(분수 팀) open(열린 이웃 수 = 길목 정보)
   동적 레이어 (update: 0.125초마다 한 단계씩 번갈아 → 레이어당 0.375초 주기):
        thr[team]  팀 관점 위협(초당 피해, ThreatMap 의 위협원을 격자에 splat)   tower[team] 적 포탑 사거리 안(1)
        minions[team] 팀 미니언 수          seen[team] 팀 기준 적 영웅이 마지막으로 서 있던 시각     obj 캠프 가치(살아 있는 캠프 골드)
   질의: at/walkable/zone/laneT/threatCell/findSafest/bestCell/rayClear + 점 질의 façade(prog/point/towerThreat/camps ...). 점 위협(threat)은 ThreatMap 해석값 (정확),
        격자 위협(threatCell)은 경로/탐색용 근사.
   ====================================================================== */
export const Z = { WALL: 0, OPEN: 1, LANE: 2, JUNGLE: 3, BASE: 4, RIVER: 5 };
export const CS = 2;
/** 모드별 맵 스펙. lane/structures/camps/fountain = 이 맵이 제공하는 것 (없으면 질의가 '없음'을 돌려준다), policy = ai/GoalPolicy 의 정책 키 */
export const MAP_SPECS = {
  canyon: { key: 'canyon', ext: 92, lane: true, structures: true, camps: true, fountain: true, policy: 'canyon' },
  arena: { key: 'arena', ext: 26, lane: false, structures: false, camps: false, fountain: false, policy: 'duel', axis: { x: 1, z: 0 } },
};
export const gridOf = () => ref.game.map;
export class MapGrid {
  constructor(game) { this.game = game; this.spec = null; this.n = 0; this.phase = 0; this.acc = 0; }
  get state() { return this.game.state; }
  /** 모드 스펙으로 정적 레이어를 굽는다 (newGame 마다, 구조물/캠프/장애물 생성 뒤) */
  bake(key) {
    const S = this.spec = MAP_SPECS[key], G = this.state, n = this.n = Math.round(2 * S.ext / CS), N = n * n, ext = this.ext = S.ext;
    this.has = { lane: S.lane, structures: S.structures, camps: S.camps, fountain: S.fountain };
    this.R = G.arena ? G.arena.R : 0; this.len = S.lane ? LANE_LEN : 2 * this.R;
    const f32 = () => new Float32Array(N);
    this.walk = new Uint8Array(N); this.cost = f32(); this.zone = new Uint8Array(N); this.lt = f32(); this.loff = f32(); this.ln = new Int8Array(N); this.views = [];
    this.camp = new Int8Array(N).fill(-1); this.fnt = new Int8Array(N).fill(-1); this.open = new Uint8Array(N);
    this.thr = [f32(), f32()]; this.tower = [new Uint8Array(N), new Uint8Array(N)]; this.minions = [new Uint8Array(N), new Uint8Array(N)]; this.seen = [f32().fill(-99), f32().fill(-99)]; this.obj = f32();
    const obs = G.obstacles || [], camps = G.camps || [];
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix, x = this.cx(ix), z = this.cx(iz), p = clampMap({ x, z }, 2.5);
      if (p.x !== x || p.z !== z) { this.zone[i] = Z.WALL; continue; }   // 영웅이 설 수 없는 곳 (경계 밖)
      let blocked = false; for (const o of obs) if (Math.hypot(x - o.x, z - o.z) < o.r + 1.1) { blocked = true; break; }   // 영웅 push-out 반경(r+0.42) + 반 셀
      let zn = Z.OPEN;
      if (S.lane) {
        const lp = projectToLane({ x, z }); this.lt[i] = lp.t; this.loff[i] = lp.off; this.ln[i] = lp.li;   // 가장 가까운 라인 기준
        zn = Math.abs(x) > 46 && Math.hypot(x - baseX(x < 0 ? 0 : 1), z) < 20 ? Z.BASE : Math.abs(lp.off) < HALF_W ? Z.LANE : Math.abs(x) < RIVER_HALF ? Z.RIVER : Z.JUNGLE;
        for (const t of [0, 1]) if (Math.hypot(x - (baseX(t) + (t === BLUE ? 2 : -2)), z) < FOUNTAIN_R - 0.5) this.fnt[i] = t;
      } else { const a = S.axis; this.lt[i] = (x * a.x + z * a.z + this.R) / (2 * this.R); this.loff[i] = -x * a.z + z * a.x; }
      this.zone[i] = zn; this.walk[i] = blocked ? 0 : 1; this.cost[i] = zn === Z.JUNGLE ? 1.15 : zn === Z.RIVER ? 1.05 : 1;
    }
    for (const c of camps) {   // 캠프 터(정글 공터): 가장 가까운 캠프의 id
      const rad = c.kind === 'boss' ? 9 : 7, i0 = this.idx(c.x, c.z); if (i0 < 0) continue;
      const k = Math.ceil(rad / CS), ix0 = i0 % n, iz0 = (i0 / n) | 0;
      for (let dz = -k; dz <= k; dz++) for (let dx = -k; dx <= k; dx++) {
        const ix = ix0 + dx, iz = iz0 + dz; if (ix < 0 || iz < 0 || ix >= n || iz >= n) continue;
        const i = iz * n + ix, d = Math.hypot(this.cx(ix) - c.x, this.cx(iz) - c.z); if (d >= rad || !this.zone[i]) continue;
        const o = this.camp[i]; if (o < 0 || d < Math.hypot(this.cx(ix) - camps[o].x, this.cx(iz) - camps[o].z)) this.camp[i] = c.id;
      }
    }
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {   // 열린 이웃 수 (≤4 = 좁은 길목)
      const i = iz * n + ix; if (!this.walk[i]) continue; let k = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && this.walkCell(ix + dx, iz + dz)) k++;
      this.open[i] = k;
    }
    this.acc = 0; this.phase = 0;
  }
  /* ---- 좌표 ---- */
  cx(i) { return -this.ext + (i + 0.5) * CS; }
  /** (x,z) 의 셀 인덱스, 격자 밖이면 -1 */
  at(x, z) { const ix = Math.floor((x + this.ext) / CS), iz = Math.floor((z + this.ext) / CS); return ix < 0 || iz < 0 || ix >= this.n || iz >= this.n ? -1 : iz * this.n + ix; }
  idx(x, z) { return this.at(x, z); }
  center(i) { return { x: this.cx(i % this.n), z: this.cx((i / this.n) | 0) }; }
  walkCell(ix, iz) { return ix >= 0 && iz >= 0 && ix < this.n && iz < this.n && this.walk[iz * this.n + ix] === 1; }
  /* ---- 정적 레이어 질의 ---- */
  walkable(x, z) { const i = this.at(x, z); return i >= 0 && this.walk[i] === 1; }
  zoneAt(x, z) { const i = this.at(x, z); return i < 0 ? Z.WALL : this.zone[i]; }
  zoneName(x, z) { return ['wall', 'open', 'lane', 'jungle', 'base', 'river'][this.zoneAt(x, z)]; }
  /** 영웅 한 명의 라인(li) 관점 뷰: prog/point/laneOff/outer/chain/openStructs 가 그 라인을 기준으로 답한다 (격자 데이터는 공유). 봇 Perception 이 s.map 으로 쓴다 */
  forLane(li) { return this.views[li] || (this.views[li] = Object.assign(Object.create(this), { lane: li })); }
  laneAtCell(x, z) { const i = this.at(x, z); return i < 0 ? 1 : this.ln[i]; }
  laneT(x, z) { const i = this.at(x, z); return i < 0 ? 0 : this.lt[i]; }
  campAt(x, z) { const i = this.at(x, z); return i < 0 ? -1 : this.camp[i]; }
  choke(x, z) { const i = this.at(x, z); return i >= 0 && this.walk[i] === 1 && this.open[i] <= 4; }
  /* ---- 동적 레이어 질의 ---- */
  threatCell(team, x, z) { const i = this.at(x, z); return i < 0 ? 0 : this.thr[team][i]; }
  minionsAt(team, x, z) { const i = this.at(x, z); return i < 0 ? 0 : this.minions[team][i]; }
  seenAt(team, x, z) { const i = this.at(x, z); return i < 0 ? -99 : this.seen[team][i]; }
  objective(x, z) { const i = this.at(x, z); return i < 0 ? 0 : this.obj[i]; }
  /** 중심 근처 반경 안에서 격자 위협이 가장 낮은 통행 가능 셀 (동률이면 가까운 쪽) → {x,z,threat} */
  findSafest(team, fx, fz, radius) { return this.bestCell((x, z, i) => -this.thr[team][i] * 1000 - Math.hypot(x - fx, z - fz), fx, fz, radius, (r) => ({ x: r.x, z: r.z, threat: this.thr[team][r.i] })); }
  /** score(x,z,i) 가 가장 큰 통행 가능 셀 → {x,z,i,score} (없으면 null) */
  bestCell(score, cx, cz, radius, wrap) {
    const i0 = this.at(cx, cz); if (i0 < 0) return null; const k = Math.ceil(radius / CS), n = this.n, ix0 = i0 % n, iz0 = (i0 / n) | 0; let best = null;
    for (let dz = -k; dz <= k; dz++) for (let dx = -k; dx <= k; dx++) {
      const ix = ix0 + dx, iz = iz0 + dz; if (!this.walkCell(ix, iz)) continue;
      const x = this.cx(ix), z = this.cx(iz); if (Math.hypot(x - cx, z - cz) > radius) continue;
      const i = iz * n + ix, sc = score(x, z, i); if (!best || sc > best.score) best = { x, z, i, score: sc };
    }
    return best && wrap ? wrap(best) : best;
  }
  /** 선분 a→b 가 통행 불가 셀을 지나지 않는가 (양 끝 skip 거리 안은 무시: 장애물 가장자리에 선 영웅/목표) */
  rayClear(ax, az, bx, bz, skip = 0) {
    const d = Math.hypot(bx - ax, bz - az), st = Math.max(1, Math.ceil(d / 0.8));
    for (let k = 0; k <= st; k++) {
      const u = k / st, x = ax + (bx - ax) * u, z = az + (bz - az) * u, l = u * d; if (l < skip || d - l < skip) continue;
      if (!this.walkable(x, z)) return false;
    }
    return true;
  }
  /** 가장 가까운 통행 가능 셀 (링 탐색) → 셀 인덱스 또는 -1 */
  nearestWalk(x, z, maxR = 8) {
    const i0 = this.at(x, z), n = this.n; if (i0 < 0) return -1; if (this.walk[i0]) return i0;
    const ix0 = i0 % n, iz0 = (i0 / n) | 0; let best = -1, bd = 1e9;
    for (let r = 1; r <= maxR && best < 0; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r || !this.walkCell(ix0 + dx, iz0 + dz)) continue;
      const d = Math.hypot(this.cx(ix0 + dx) - x, this.cx(iz0 + dz) - z); if (d < bd) { bd = d; best = (iz0 + dz) * n + ix0 + dx; }
    }
    return best;
  }
  /* ---- 점 질의 façade: AI 가 G.towers/Lane/baseX 를 직접 보지 않고 묻는다 (맵이 제공하지 않으면 '없음') ---- */
  /** 팀 관점 진행 거리 (라인 맵: 호 길이, 라인 없는 맵: 스펙 축 투영) 0 = 자기 쪽 끝 .. len = 적 쪽 끝 */
  prog(team, p) { if (this.spec.lane) return laneProg(team, p, this.lane); const a = this.spec.axis, v = p.x * a.x + p.z * a.z; return team === BLUE ? v + this.R : this.R - v; }
  /** 진행 거리 prog, 법선 오프셋 off 의 점 + 적 쪽 단위 방향 {x,z,fx,fz} */
  point(team, prog, off = 0) {
    if (this.spec.lane) return lanePoint(team, prog, off, this.lane ?? 1);
    const a = this.spec.axis, k = team === BLUE ? 1 : -1, al = (team === BLUE ? prog - this.R : this.R - prog);
    return { x: a.x * al - a.z * off, z: a.z * al + a.x * off, fx: a.x * k, fz: a.z * k };
  }
  /** 라인(축) 법선 방향 오프셋 */
  laneOff(p) { return this.spec.lane ? projectToLane(p, this.lane).off : -p.x * this.spec.axis.z + p.z * this.spec.axis.x; }
  /** 벽/경계까지 여유 (최대 9): 라인 맵은 라인 폭 안에서만, 라인 없는 맵은 경계까지 */
  edgeRoom(p) {
    if (this.spec.lane) { const o = Math.abs(projectToLane(p, this.lane).off); return o < HALF_W + 1 ? HALF_W - o : 9; }
    return Math.min(9, this.R - 2.5 - Math.hypot(p.x, p.z));
  }
  /** 귀환/분수 지점 (분수가 없는 맵: 내 쪽 라인 끝 근처) */
  home(team) { return this.spec.fountain ? { x: baseX(team) + (team === BLUE ? 2 : -2), z: 0 } : this.point(team, 6, 0); }
  homeDist(team, p) { return this.spec.fountain ? Math.hypot(p.x - baseX(team), p.z) : 99; }
  inHome(p, team) { return this.spec.fountain && Math.hypot(p.x - (baseX(team) + (team === BLUE ? 2 : -2)), p.z) < FOUNTAIN_R - 0.5; }
  towers(team) { return this.state.towers[team] || []; }
  /** 팀 관점에서 (x,z) 를 사거리에 두는 적 포탑 (margin 만큼 여유) */
  towerThreat(x, z, team, margin = 1) { for (const s of this.towers(1 - team)) if (!s.dead && Math.hypot(x - s.x, z - s.z) < s.range + margin) return s; return null; }
  nearOwnTower(team, p, margin = 1) { return this.towers(team).some((t) => !t.dead && Math.hypot(p.x - t.x, p.z - t.z) < t.range + margin); }
  outer(team) { return this.has.structures ? this.game.world.outerStruct(team, this.lane ?? 1) : null; }
  /** 라인 뷰: 그 라인의 사슬 [t1,t2,t3,inhib,twinA,twinB,nexus], 기본 맵: 모든 구조물 */
  chain(team) { return this.lane === undefined ? this.state.chain[team] || [] : (this.state.chains[team] || [])[this.lane] || []; }
  openStructs(team) { return this.has.structures ? this.game.world.openStructs(team, this.lane ?? 1) : []; }
  camps() { return this.has.camps ? this.game.world.campList() : []; }
  /** (x,z) 에 서 있을 팀 영웅이 받을 초당 예상 피해 (해석값) */
  threat(team, x, z) { return ThreatMap.of(team).at(x, z); }
  /* ---- 동적 레이어 갱신 (시뮬레이션 시스템: 유닛 갱신 전에) ---- */
  update(dt) { this.acc += dt; if (this.acc < 0.125) return; this.acc -= 0.125; this.dyn(this.phase); this.phase = (this.phase + 1) % 3; }
  /** 단계 0/1 = 팀 0/1 위협·포탑 레이어, 단계 2 = 미니언·영웅 목격·캠프 가치 */
  dyn(ph) {
    const G = this.state; if (!this.spec) return;
    if (ph < 2) {
      const T = ThreatMap.of(ph).refresh(), th = this.thr[ph], tw = this.tower[ph]; th.fill(0); tw.fill(0);
      for (const s of T.src) this.splat(th, s.x, s.z, s.r + s.soft, (d) => (d < s.r ? s.w : s.w * 0.4));
      for (const s of T.safe) this.splat(th, s.x, s.z, s.r, () => -s.w);
      for (let i = 0; i < th.length; i++) if (th[i] < 0) th[i] = 0;
      for (const t of this.towers(1 - ph)) if (!t.dead) this.splat(tw, t.x, t.z, t.range + 1, () => 1, true);
      return;
    }
    this.minions[0].fill(0); this.minions[1].fill(0); this.obj.fill(0);
    for (const u of G.units) {
      if (u.dead) continue; const i = this.at(u.x, u.z); if (i < 0) continue;
      if (u.type === 'minion') { const m = this.minions[u.team]; if (m[i] < 255) m[i]++; }
      else if (u.type === 'hero') this.seen[1 - u.team][i] = G.t;   // 상대 팀 입장에서 '적 영웅이 여기 있었다'
    }
    for (const c of this.camps()) if (c.alive) { const v = c.members.reduce((a, m) => a + (m.dead ? 0 : m.gold), 0); this.splat(this.obj, c.x, c.z, 3, () => v, true); }
  }
  splat(arr, x, z, R, val, set = false) {
    const n = this.n, k = Math.ceil(R / CS) + 1;
    const ix0 = Math.floor((x + this.ext) / CS), iz0 = Math.floor((z + this.ext) / CS);
    for (let iz = Math.max(0, iz0 - k); iz <= Math.min(n - 1, iz0 + k); iz++) for (let ix = Math.max(0, ix0 - k); ix <= Math.min(n - 1, ix0 + k); ix++) {
      const d = Math.hypot(this.cx(ix) - x, this.cx(iz) - z); if (d >= R) continue; const v = val(d), j = iz * n + ix;
      if (set) arr[j] = Math.max(arr[j], v); else arr[j] += v;
    }
  }
}
