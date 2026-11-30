/**
 * 엔진이 알려 준 충돌 충격을 칸 피해로 바꾼다. 같은 칸 쌍에 쌓인 에너지는 합치고, 약한 재료가 더 많이 받는다.
 */
import { CONFIG } from '../core/config';
import { LivingEntity } from '../entity/livingEntity';
import { Block } from '../world/blocks';
import { MATERIAL, impactDamage } from '../world/materials';
import type { Impact } from '../physics';
import type { Ship } from '../ships/ship';
import type { Sim } from '../sim';

export class ImpactSystem {
  /** 생명체(엔티티 id, 플레이어 -id)가 구조물에 마지막으로 다친 시각 (sim.time) */
  private readonly lastHit = new Map<number, number>();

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

  /**
   * 움직이는 구조물(쓰러지는 나무, 배, 잔해)이 생명체(엔티티, 플레이어)와 부딪힌 것을 처리한다.
   * 상대 속도가 최소 속도를 넘으면 충격 에너지로 양쪽이 피해를 입는다: 생명체는 경도만큼 무뎌지고(약한 충격은 피해 0), 구조물의 칸도 상한다.
   * 엔티티는 지형과 부딪히는 몸이 아니라서(자기 이동 코드로 걷는다) 겹침을 직접 본다.
   * 피해는 서로 다가가는 속도(부딪힌 칸에서 생명체 쪽으로의 상대 속도 성분)로 계산한다: 큰 구조물이 천천히 돌 때 가장자리 속도나 옆으로 스치는 움직임은 피해가 아니다.
   * 같은 생명체는 쿨다운(CONFIG.bodyImpact.cooldown) 동안 다시 다치지 않고, 플레이어는 한 번에 playerMaxHit 까지만 다친다.
   */
  applyBodies(): void {
    const sim = this.sim;
    const B = CONFIG.bodyImpact;
    const minV = CONFIG.work.impactMinSpeed;
    const unit = CONFIG.ship.massUnitKg;
    const tmp = { x: 0, y: 0, z: 0 };
    if (this.lastHit.size > 256) for (const [k, t] of this.lastHit) if (sim.time - t > B.cooldown) this.lastHit.delete(k);
    for (const ship of sim.ships) {
      if (ship.pinned || ship.asleep) continue;
      const w = Math.hypot(ship.wx, ship.wy, ship.wz);
      if (ship.speed + w * ship.radius < minV) continue;
      const hitCells: { cell: [number, number, number]; id: number; energy: number }[] = [];
      const test = (who: number, x: number, y: number, z: number, w3: number, h: number, vx: number, vy: number, vz: number, mass: number): { cell: [number, number, number]; id: number; energy: number; dmg: number } | null => {
        if (sim.time - (this.lastHit.get(who) ?? -1e9) < B.cooldown) return null;
        if (Math.hypot(x - ship.x, y - ship.y, z - ship.z) > ship.radius + 2) return null;
        const l = ship.worldToLocal(x, y + h / 2, z, tmp);
        const r = w3 / 2 + 0.1;
        let best: [number, number, number] | null = null;
        for (let cx = Math.floor(l.x - r); cx <= Math.floor(l.x + r); cx++)
          for (let cy = Math.floor(l.y - h / 2); cy <= Math.floor(l.y + h / 2); cy++)
            for (let cz = Math.floor(l.z - r); cz <= Math.floor(l.z + r); cz++) if (!best && ship.isSolidCell(cx, cy, cz)) best = [cx, cy, cz];
        if (!best) return null;
        // 부딪힌 칸의 속도 (구조물의 선속도 + 회전)
        const wp = ship.localToWorld(best[0] + 0.5, best[1] + 0.5, best[2] + 0.5, { x: 0, y: 0, z: 0 });
        const rx = wp.x - ship.x, ry = wp.y - ship.y, rz = wp.z - ship.z;
        const cvx = ship.vx + (ship.wy * rz - ship.wz * ry), cvy = ship.vy + (ship.wz * rx - ship.wx * rz), cvz = ship.vz + (ship.wx * ry - ship.wy * rx);
        // 부딪힌 칸에서 생명체 쪽으로 다가가는 속도만 센다 (멀어지거나 옆으로 스치면 피해 없음)
        const nx = x - wp.x, ny = y + h / 2 - wp.y, nz = z - wp.z;
        const nl = Math.hypot(nx, ny, nz) || 1;
        const rel = ((cvx - vx) * nx + (cvy - vy) * ny + (cvz - vz) * nz) / nl;
        if (rel < minV) return null;
        const shipKg = Math.max(1, ship.mass * unit);
        const meff = 1 / (1 / shipKg + 1 / mass);
        const energy = 0.5 * meff * rel * rel;
        this.lastHit.set(who, sim.time);
        return { cell: best, id: ship.body.getBlock(best[0], best[1], best[2]), energy, dmg: Math.max(0, energy * B.hpPerJoule) };
      };
      for (const e of sim.entities.list) {
        if (!(e instanceof LivingEntity) || e.removed || e.dead || e.ship === ship.id) continue;
        const wp = e.worldPos(sim);
        const h = test(e.id, wp.x, wp.y, wp.z, e.width, e.height, e.vx, e.vy, e.vz, e.bodyMass);
        if (!h) continue;
        const real = Math.max(0, h.dmg - e.hardness); // 경도: 약한 충격은 피해 0
        if (real > 0) e.takeDamage(real, sim, '');
        hitCells.push({ cell: h.cell, id: h.id, energy: h.energy });
      }
      for (const p of sim.players) {
        if (p.dead || p.groundShip === ship.id || p.mounted === ship.id || p.cart === ship.id) continue; // 자기가 끄는 수레에는 다치지 않는다
        const under = p.groundShip ? sim.getShip(p.groundShip) : undefined;
        const pvx = p.vx + (under?.vx ?? 0), pvy = p.vy + (under?.vy ?? 0), pvz = p.vz + (under?.vz ?? 0);
        const h = test(-p.id, p.x, p.y, p.z, CONFIG.player.width, CONFIG.player.height, pvx, pvy, pvz, CONFIG.player.bodyMass);
        if (!h) continue;
        const real = Math.min(B.playerMaxHit, Math.max(0, h.dmg - B.hardness));
        if (real > 0) sim.vitals.damage(p, real, '구조물에 부딪힘');
        hitCells.push({ cell: h.cell, id: h.id, energy: h.energy });
      }
      // 구조물 쪽 칸도 상한다
      let broke = false;
      for (const c of hitCells) {
        if (c.id <= 0) continue;
        const [x, y, z] = c.cell;
        if (ship.body.addDamage(x, y, z, impactDamage(c.id, c.energy * B.structureShare, true)) >= 1 && ship.body.setBlock(x, y, z, Block.Air)) {
          broke = true;
          sim.dropSystem.spawnYield(c.id, ship, x, y, z);
        }
      }
      if (broke) sim.collapse.splitShip(ship);
    }
  }
}
