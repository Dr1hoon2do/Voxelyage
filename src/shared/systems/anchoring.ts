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
