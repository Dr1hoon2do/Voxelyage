/**
 * HarborSystem — 항구에 상인을 세운다. 항구는 섬 생성 때 결정되는 자리(WorldGen.harborSites)이고,
 * 플레이어가 가까이 오면 그곳에 상인 NPC 를 한 번만 만든다. 이미 세운 항구는 저장한다.
 */
import type { Sim } from '../sim';

const SCAN_RADIUS = 220; // 플레이어 주변 이 거리 안의 항구에 상인을 세운다
const SCAN_EVERY = 2; // 초

export class HarborSystem {
  /** 사용자 지정 월드 생성기를 쓰는 시험에서는 끈다 */
  auto = true;
  private t = 0;
  private readonly founded = new Set<string>();

  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    this.t += dt;
    if (this.t < SCAN_EVERY) return;
    this.t = 0;
    if (this.auto) this.found();
  }

  /** 플레이어 가까이에 있는 항구에 상인을 세운다 */
  found(): void {
    for (const p of this.sim.players) {
      for (const h of this.sim.gen.harborSites(p.x - SCAN_RADIUS, p.z - SCAN_RADIUS, p.x + SCAN_RADIUS, p.z + SCAN_RADIUS)) {
        if (this.founded.has(h.key)) continue;
        this.founded.add(h.key);
        this.sim.spawnNpc('merchant', h.x, h.y, h.z, h.yaw, { key: h.key });
      }
    }
  }

  snapshot(): string[] {
    return [...this.founded];
  }

  restore(keys: string[] | undefined): void {
    this.founded.clear();
    for (const k of keys ?? []) this.founded.add(k);
  }
}
