/**
 * 엔진이 알려 준 충돌 충격을 칸 피해로 바꾼다. 같은 칸 쌍에 쌓인 에너지는 합치고, 약한 재료가 더 많이 받는다.
 */
import { Block } from '../world/blocks';
import { MATERIAL, impactDamage } from '../world/materials';
import type { Impact } from '../physics';
import type { Ship } from '../ships/ship';
import type { Sim } from '../sim';

export class ImpactSystem {
  constructor(private readonly sim: Sim) {}

  /**
   * 엔진이 알려 준 충돌 충격을 칸 피해로 바꾼다.
   * 같은 칸 쌍에 쌓인 에너지는 합치고, 약한 재료가 더 많이 받는다. 부서진 몸체는 갈라졌는지 확인한다.
   */
  apply(list: Impact[]): void {
    if (!list.length) return;
    const merged = new Map<string, Impact>();
    for (const im of list) {
      const k = `${im.a.id},${im.ax},${im.ay},${im.az}|${im.b ? im.b.id : 'w'},${im.bx},${im.by},${im.bz}`;
      const m = merged.get(k);
      if (m) m.energy += im.energy;
      else merged.set(k, { ...im });
    }
    const hurt = new Set<Ship>();
    const worldBroken: { x: number; y: number; z: number; dir: { x: number; z: number } }[] = [];
    for (const im of merged.values()) {
      const { a, b } = im;
      const ida = a.body.getBlock(im.ax, im.ay, im.az);
      if (ida <= 0) continue;
      const idb = b ? b.body.getBlock(im.bx, im.by, im.bz) : this.sim.world.getBlock(im.bx, im.by, im.bz);
      if (idb <= 0) continue;
      const ba = MATERIAL[ida]?.brittle ?? 1;
      const bb = MATERIAL[idb]?.brittle ?? 1;
      const share = ba / (ba + bb); // 약한 쪽이 에너지를 더 받는다
      // 선박·잔해(구조물)의 칸은 강도가 낮아 더 많이 다친다 (damage.ts)
      if (a.body.addDamage(im.ax, im.ay, im.az, impactDamage(ida, im.energy * share, true)) >= 1 && a.body.setBlock(im.ax, im.ay, im.az, Block.Air)) {
        hurt.add(a);
        this.sim.dropSystem.spawnYield(ida, a, im.ax, im.ay, im.az);
      }
      if (b) {
        if (b.body.addDamage(im.bx, im.by, im.bz, impactDamage(idb, im.energy * (1 - share), true)) >= 1 && b.body.setBlock(im.bx, im.by, im.bz, Block.Air)) {
          hurt.add(b);
          this.sim.dropSystem.spawnYield(idb, b, im.bx, im.by, im.bz);
        }
      } else if (this.sim.world.addDamage(im.bx, im.by, im.bz, impactDamage(idb, im.energy * (1 - share))) >= 1 && this.sim.world.setBlock(im.bx, im.by, im.bz, Block.Air)) {
        worldBroken.push({ x: im.bx, y: im.by, z: im.bz, dir: this.sim.collapse.cardinal(a.vx, a.vz) });
        this.sim.dropSystem.spawnYield(idb, undefined, im.bx, im.by, im.bz);
      }
    }
    for (const s of hurt) this.sim.collapse.splitShip(s);
    for (const w of worldBroken) this.sim.collapse.afterWorldRemoval(w.x, w.y, w.z, w.dir);
  }
}
