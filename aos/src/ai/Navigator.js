import { G } from '../core/state.js';
import { gridOf } from '../world/MapGrid.js';

/* ======================================================================
   Navigator: 격자(MapGrid) 위 경로 탐색. 봇 한 명당 하나(bot.nav). botMove 가 '이번 틱에 향할 지점'을 여기서 받는다.
   - 목표까지 직선이 통행 가능(rayClear)이면 경로 없이 그대로 (평소 라인/정글 이동은 비용 0).
   - 막혀 있으면 A*(8방향, 모서리 가로지르기 금지) → string pulling(가시선 닿는 가장 먼 점으로 줄이기) → 웨이포인트 추종.
     비용 = 셀 이동 비용 + (교전 아닐 때) 격자 위협/영웅 체력. 교전 이동은 위협 비용을 끈다.
   - 진동 방지: 재계획은 0.5초마다·목표가 2.5 이상 움직였을 때·막혀 멈췄을 때만, 이전 경로의 셀은 비용 -10%(경로 고착). 웨이포인트는 앞으로만 진행.
   - 유닛(미니언/영웅) 회피는 botMove 의 단거리 조향이 맡는다 (여기는 정적 지형만).
   ====================================================================== */
const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
let stamp = 0, gS = null, from = null, mark = null;
export class Navigator {
  constructor(bot) { this.bot = bot; this.path = null; this.wi = 0; this.gx = 0; this.gz = 0; this.replanT = 0; this.prevSet = null; this.lastDetour = 0; this.legs = 0; }
  /** 이번 틱에 향할 지점 [x,z] (경로가 없으면 목표 그대로) */
  next(h, tx, tz, engage) {
    const map = gridOf(), skip = 1.7;
    if (!map || !map.walk || Math.hypot(tx - h.x, tz - h.z) < 2 || map.rayClear(h.x, h.z, tx, tz, skip)) { this.path = null; return [tx, tz]; }
    const b = this.bot, detoured = b && b.detourT > G.t && b.detourT !== this.lastDetour;
    if (detoured) this.lastDetour = b.detourT;
    if (!this.path || G.t >= this.replanT || detoured || Math.hypot(tx - this.gx, tz - this.gz) > 2.5) this.plan(h, tx, tz, engage, map);
    const P = this.path; if (!P) return [tx, tz];
    while (this.wi < P.length - 1 && (Math.hypot(P[this.wi][0] - h.x, P[this.wi][1] - h.z) < 1.2 || map.rayClear(h.x, h.z, P[this.wi + 1][0], P[this.wi + 1][1], skip))) this.wi++;
    return P[this.wi];
  }
  plan(h, tx, tz, engage, map) {
    this.replanT = G.t + 0.5; this.gx = tx; this.gz = tz;
    const n = map.n, s0 = map.at(h.x, h.z), g0 = map.nearestWalk(tx, tz);
    if (s0 < 0 || g0 < 0) { this.path = null; return; }
    const N = n * n; if (!gS || gS.length !== N) { gS = new Float32Array(N); from = new Int32Array(N); mark = new Uint32Array(N); }
    stamp++;
    const team = h.team, hs = Math.max(40, h.hp + h.shield), thr = engage ? null : map.thr[team], prev = this.prevSet;
    const gxc = g0 % n, gzc = (g0 / n) | 0, heur = (i) => { const dx = Math.abs((i % n) - gxc), dz = Math.abs(((i / n) | 0) - gzc); return (dx + dz + (1.4142 - 2) * Math.min(dx, dz)) * 1; };
    // 이진 힙 (f, idx): 같은 f 는 idx 가 작은 쪽 (결정적)
    const hf = [], hi = [];
    const push = (f, i) => { let k = hf.length; hf.push(f); hi.push(i); while (k > 0) { const p = (k - 1) >> 1; if (hf[p] < f || (hf[p] === f && hi[p] < i)) break; hf[k] = hf[p]; hi[k] = hi[p]; k = p; } hf[k] = f; hi[k] = i; };
    const pop = () => { const r = hi[0], f = hf.pop(), i = hi.pop(), L = hf.length; if (L) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= L) break; if (c + 1 < L && (hf[c + 1] < hf[c] || (hf[c + 1] === hf[c] && hi[c + 1] < hi[c]))) c++; if (hf[c] > f || (hf[c] === f && hi[c] > i)) break; hf[k] = hf[c]; hi[k] = hi[c]; k = c; } hf[k] = f; hi[k] = i; } return r; };
    mark[s0] = stamp; gS[s0] = 0; from[s0] = -1; push(heur(s0), s0);
    const closed = new Set(); let found = false;
    while (hf.length) {
      const c = pop(); if (closed.has(c)) continue; closed.add(c);
      if (c === g0) { found = true; break; }
      const cx = c % n, cz = (c / n) | 0;
      for (const [dx, dz, w] of D8) {
        const nx = cx + dx, nz = cz + dz; if (!map.walkCell(nx, nz)) continue;
        if (dx && dz && !(map.walkCell(cx + dx, cz) && map.walkCell(cx, cz + dz))) continue;
        const j = nz * n + nx; if (closed.has(j)) continue;
        let step = w * map.cost[j]; if (thr) step += Math.min(1.5, thr[j] / hs * 3) * w * 2; if (prev && prev.has(j)) step *= 0.9;
        const g = gS[c] + step; if (mark[j] === stamp && g >= gS[j]) continue;
        mark[j] = stamp; gS[j] = g; from[j] = c; push(g + heur(j), j);
      }
    }
    if (!found) { this.path = null; return; }
    const cells = []; for (let c = g0; c >= 0; c = from[c]) cells.push(c); cells.reverse();
    const pts = [[h.x, h.z]]; for (let k = 1; k < cells.length; k++) { const q = map.center(cells[k]); pts.push([q.x, q.z]); }
    pts.push([tx, tz]);
    const out = []; let i = 0;   // string pulling
    while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !map.rayClear(pts[i][0], pts[i][1], pts[j][0], pts[j][1], 1.7)) j--; out.push(pts[j]); i = j; }
    this.path = out; this.wi = 0; this.prevSet = new Set(cells);
  }
}
