/**
 * TownSystem — 마을에 사람들을 세운다. 마을은 월드 생성 때 정해진 자리(WorldGen.sites)이고,
 * 플레이어가 가까이 오면 그곳의 길드 접수원, 대장장이, 잡화상, 마을 사람을 한 번만 만든다. 세운 마을은 저장한다.
 */
import type { Sim } from '../sim';

const SCAN_RADIUS = 140;
const SCAN_EVERY = 2; // 초

export class TownSystem {
  private t = 0;
  private readonly founded = new Set<string>();

  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    this.t += dt;
    if (this.t < SCAN_EVERY) return;
    this.t = 0;
    for (const p of this.sim.players) {
      for (const v of this.sim.gen.sites('village', p.x - SCAN_RADIUS, p.z - SCAN_RADIUS, p.x + SCAN_RADIUS, p.z + SCAN_RADIUS)) {
        if (this.founded.has(v.key)) continue;
        this.founded.add(v.key);
        this.sim.world.ensureChunk(Math.floor(v.x / 16), Math.floor(v.y / 16), Math.floor(v.z / 16));
        v.npcs.forEach((n, i) => this.sim.spawnNpc(n.kind, n.x, n.y, n.z, n.yaw, { key: `${v.key}#${i}` }));
      }
    }
  }

  /** 가장 가까운 마을 (없으면 null): 쓰러졌을 때 깨어날 곳 */
  nearest(x: number, z: number, radius = 3000): { x: number; y: number; z: number } | null {
    const list = this.sim.gen.sites('village', x - radius, z - radius, x + radius, z + radius);
    list.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return list[0] ?? null;
  }

  snapshot(): string[] {
    return [...this.founded];
  }

  restore(keys: string[] | undefined): void {
    this.founded.clear();
    for (const k of keys ?? []) this.founded.add(k);
  }
}
