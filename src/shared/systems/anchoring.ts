/**
 * 닻 관리: 내리고 올리는 규칙과 목록. 움직임(로프·가라앉기·버티기)은 물리 엔진이 한다 (physics/anchorBodies.ts).
 */
import type { Anchor, AnchorSnapshot } from '../ships/anchors';
import { CONFIG } from '../core/config';
import type { Ship } from '../ships/ship';
import type { Sim } from '../sim';

export class AnchorSystem {
  list: Anchor[] = [];
  nextId = 1;

  constructor(private readonly sim: Sim) {}

  /** 구조물의 로컬 칸(lx,ly,lz)에서 닻을 내린다. 이미 같은 구조물에 닻이 있으면 하나만 둔다 */
  drop(ship: Ship, lx: number, ly: number, lz: number, length = CONFIG.ship.anchor.length): Anchor {
    this.raiseOf(ship.id);
    const p = ship.localToWorld(lx + 0.5, ly + 0.5, lz + 0.5, { x: 0, y: 0, z: 0 });
    const a: Anchor = { id: this.nextId++, ship: ship.id, lx: lx + 0.5, ly: ly + 0.5, lz: lz + 0.5, length, x: p.x, y: p.y - 0.4, z: p.z, vx: ship.vx, vy: 0, vz: ship.vz };
    this.list.push(a);
    return a;
  }

  /** 닻 올리기를 시작하거나 멈춘다 (닻줄을 감는 중이면 멈춘다). 상태가 바뀌었으면 true */
  setHoisting(shipId: number, on: boolean): boolean {
    const a = this.anchorOf(shipId);
    if (!a || !!a.hoisting === on) return false;
    a.hoisting = on;
    return true;
  }

  /** 매 틱: 올리는 중인 닻의 줄을 감고, 배 가까이 오면 거둔다 */
  update(dt: number): void {
    for (const a of [...this.list]) {
      if (!a.hoisting) continue;
      const ship = this.sim.getShip(a.ship);
      if (!ship) continue;
      const p = ship.localToWorld(a.lx, a.ly, a.lz, { x: 0, y: 0, z: 0 });
      const dist = Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z);
      if (dist < CONFIG.ship.anchor.catchDist) {
        this.raise(a.id); // 거두었다
        continue;
      }
      a.length = Math.max(1, Math.min(a.length, dist + 0.5) - CONFIG.ship.anchor.hoistSpeed * dt);
    }
  }

  /** 닻을 올린다 (목록에서 뺀다). 올렸으면 true */
  raise(id: number): boolean {
    const n = this.list.length;
    this.list = this.list.filter((a) => a.id !== id);
    return this.list.length !== n;
  }

  /** 그 구조물의 닻을 모두 올린다 */
  raiseOf(shipId: number): boolean {
    const n = this.list.length;
    this.list = this.list.filter((a) => a.ship !== shipId);
    return this.list.length !== n;
  }

  anchorOf(shipId: number): Anchor | undefined {
    return this.list.find((a) => a.ship === shipId);
  }

  /** 구조물이 사라졌으면 그 닻도 없앤다 */
  prune(): void {
    if (!this.list.length) return;
    const ids = new Set(this.sim.ships.map((s) => s.id));
    if (this.list.some((a) => !ids.has(a.ship))) this.list = this.list.filter((a) => ids.has(a.ship));
  }

  snapshot(): AnchorSnapshot[] {
    return this.list.map((a) => ({ id: a.id, ship: a.ship, lx: a.lx, ly: a.ly, lz: a.lz, length: a.length, x: a.x, y: a.y, z: a.z }));
  }

  restore(snaps: AnchorSnapshot[] | undefined): void {
    this.list = (snaps ?? []).map((s) => ({ ...s, vx: 0, vy: 0, vz: 0 }));
    this.nextId = Math.max(1, ...this.list.map((a) => a.id + 1));
  }
}
