/**
 * ExplorationSystem — 탐험한 곳(지도)과 새로 찾은 항구(항해일지).
 * 플레이어가 지나간 둘레 EXPLORE_RADIUS 안의 격자 칸을 '탐험함'으로 표시하고, 가까이 간 항구를 일지에 적는다.
 */
import { harborName } from '../world/harborNames';
import type { Sim } from '../sim';

export const EXPLORE_CELL = 32;
const EXPLORE_RADIUS = 96;
const HARBOR_SEE = 130;
const EVERY = 1;

export const cellKey = (cx: number, cz: number): number => (cx + 8192) * 16384 + (cz + 8192);
export const cellOf = (key: number): [number, number] => [Math.floor(key / 16384) - 8192, (key % 16384) - 8192];

export class ExplorationSystem {
  private t = 0;
  private last = new Map<number, string>();

  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = EVERY;
    for (const p of this.sim.players) {
      if (p.dead) continue;
      this.reveal(p.id, p.x, p.z);
      this.findHarbors(p.id, p.x, p.z);
      this.sim.quests.checkExplore(p);
    }
  }

  /** (x,z) 둘레를 탐험한 칸으로 표시한다. 새로 밝혀진 칸 수 */
  reveal(playerId: number, x: number, z: number): number {
    const pr = this.sim.progress.of(playerId);
    const cx0 = Math.floor(x / EXPLORE_CELL), cz0 = Math.floor(z / EXPLORE_CELL);
    // 같은 칸에서 반복 계산하지 않는다
    const sig = `${cx0},${cz0}`;
    if (this.last.get(playerId) === sig) return 0;
    this.last.set(playerId, sig);
    const R = Math.ceil(EXPLORE_RADIUS / EXPLORE_CELL);
    let n = 0;
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        if (Math.hypot(dx, dz) * EXPLORE_CELL > EXPLORE_RADIUS) continue;
        const k = cellKey(cx0 + dx, cz0 + dz);
        if (!pr.explored.has(k)) {
          pr.explored.add(k);
          n++;
        }
      }
    return n;
  }

  /** 가까운 항구를 발견하면 일지에 적는다 */
  private findHarbors(playerId: number, x: number, z: number): void {
    const pr = this.sim.progress.of(playerId);
    for (const h of this.sim.gen.harborSites(x - HARBOR_SEE, z - HARBOR_SEE, x + HARBOR_SEE, z + HARBOR_SEE)) {
      if (pr.harbors[h.key]) continue;
      if (Math.hypot(h.x - x, h.z - z) > HARBOR_SEE) continue;
      const name = harborName(h.key);
      pr.harbors[h.key] = name;
      this.sim.progress.log(playerId, `새 항구를 발견했다: ${name} (x ${Math.round(h.x)}, z ${Math.round(h.z)})`);
      this.sim.events.push(playerId, `항구 발견: ${name}`, 'good');
    }
  }
}
