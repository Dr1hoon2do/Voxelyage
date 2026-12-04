/**
 * 바닥 아이템 더미 관리: 블록이 부서지면 재료가 떨어지고, 버린 것이 던져지고, 플레이어가 줍는다.
 * 움직임은 물리 엔진이 한다 (physics/dropBodies.ts). 여기는 개수·수명·병합·줍기 규칙이다.
 */
import { CONFIG } from '../core/config';
import { DROP_LIFETIME, dropLimit, mergeDrops, type Drop } from '../gameplay/drops';
import { MATERIAL } from '../world/materials';
import { baseOf, batchKey, isBatchKey } from '../gameplay/batch';
import { ITEMS } from '../gameplay/items';
import { hash2 } from '../core/noise';
import type { PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import type { Sim } from '../sim';

/** 제작에 바닥 아이템을 쓸 수 있는 거리 (m) */
export const CRAFT_REACH = 4;
/** 죽어서 떨어진 짐이 일반 더미보다 더 오래 남는 시간 (초) */
const DEATH_DROP_EXTRA_LIFE = 3600;

export class DropSystem {
  list: Drop[] = [];
  nextId = 1;
  private clock = 0;

  constructor(private readonly sim: Sim) {}

  /** 블록이 부서진 자리(월드 칸 또는 선박 로컬 칸)에 그 재료 더미를 떨어뜨린다 */
  spawnYield(id: number, ship: Ship | undefined, x: number, y: number, z: number): void {
    this.sim.blockStates.dropContents(ship ? ship.body : this.sim.world, ship, x, y, z); // 내용물이 있던 블록이면 내용물도 떨어진다
    if (this.sim.creative) return; // 크리에이티브는 블록이 아이템으로 떨어지지 않는다
    const m = MATERIAL[id];
    if (!m?.yield) return;
    this.spawnItemAt(m.yield[0], m.yield[1], ship, x, y, z);
    const h = (k: number) => hash2(this.nextId * 31 + k, Math.floor(this.sim.time * 60), this.sim.seed) - 0.5;
    if (m.bonus && h(4) + 0.5 < m.bonus[2]) this.spawnItemAt(m.bonus[0], m.bonus[1], ship, x, y, z);
    if (m.bonus2 && h(5) + 0.5 < m.bonus2[2]) this.spawnItemAt(m.bonus2[0], m.bonus2[1], ship, x, y, z);
    if (m.bonus3 && h(6) + 0.5 < m.bonus3[2]) this.spawnItemAt(m.bonus3[0], m.bonus3[1], ship, x, y, z);
  }

  /** 칸(월드 칸 또는 선박 로컬 칸) 위로 아이템 더미를 튀어 오르게 떨어뜨린다 */
  spawnItemAt(item: number, n: number, ship: Ship | undefined, x: number, y: number, z: number): void {
    const c = { x: x + 0.5, y: y + 0.5, z: z + 0.5 };
    if (ship) ship.localToWorld(c.x, c.y, c.z, c);
    const h = (k: number) => hash2(this.nextId * 31 + k, Math.floor(this.sim.time * 60), this.sim.seed) - 0.5;
    this.spawnDrop(item, n, c.x, c.y, c.z, h(1) * 1.6, 1.5 + h(2), h(3) * 1.6);
  }

  spawnDrop(item: number, n: number, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): Drop {
    // 상하는 아이템은 바닥에서도 늙어야 하므로 떨어뜨릴 때 만든 시각을 적어 둔다 (월드 시계 기준)
    const key = !isBatchKey(item) && ITEMS[item]?.shelfLife ? batchKey(item, this.sim.clock.hourStamp) : item;
    const d: Drop = { id: this.nextId++, item: key, n, x, y, z, vx, vy, vz, age: 0, ship: 0 };
    this.list.push(d);
    if (this.list.length > dropLimit()) {
      // 너무 많으면 가장 오래된 더미부터 지운다
      let oi = 0;
      for (let i = 1; i < this.list.length; i++) if (this.list[i].age > this.list[oi].age) oi = i;
      this.list.splice(oi, 1);
    }
    return d;
  }

  /**
   * 죽었을 때: 가진 것을 전부 그 자리에 떨어뜨린다 (주머니, 모든 가방과 그 안의 것, 가방 자체, 장비, 금화까지).
   * 사망 벌칙이다. 일반 더미보다 훨씬 오래 남는다(나이를 음수로 시작해 수명을 늘려 둔다). 돌아와서 주우면 된다.
   */
  dropAllOnDeath(p: PlayerState): number {
    const inv = this.sim.inventoryOf(p);
    const all: [number, number][] = [];
    const scan = (c: Record<number, number>) => {
      for (const k in c) if (c[k] > 0) all.push([Number(k), c[k]]);
    };
    scan(inv.pockets);
    for (const b of inv.bags) {
      scan(b.contents);
      all.push([b.item, 1]); // 가방 자체도 떨어진다
    }
    all.forEach(([item, n], i) => {
      const a = hash2(p.id * 131 + i, 7, this.sim.seed) * Math.PI * 2;
      const r = 0.4 + hash2(p.id * 131 + i, 8, this.sim.seed) * 0.9;
      const d = this.spawnDrop(item, n, p.x + Math.cos(a) * 0.3, p.y + 1.1, p.z + Math.sin(a) * 0.3, Math.cos(a) * r, 2 + hash2(i, 9, this.sim.seed), Math.sin(a) * r);
      d.age = -DEATH_DROP_EXTRA_LIFE;
    });
    inv.restore({ pockets: {}, bags: [], held: 0 });
    return all.length;
  }

  /** 가방에서 꺼낸 것을 플레이어 앞(dx,dz 방향)에 던진다 */
  dropItem(p: PlayerState, item: number, n: number, dx: number, dz: number): void {
    const l = Math.hypot(dx, dz) || 1;
    this.spawnDrop(item, n, p.x + (dx / l) * 0.7, p.y + 1.2, p.z + (dz / l) * 0.7, (dx / l) * 2.2, 1.2, (dz / l) * 2.2);
  }

  /** 더미의 나이를 먹이고, 수명이 다했거나 합쳐진 것을 정리한다 (움직임은 물리 엔진이 한다) */
  age(dt: number): void {
    if (!this.list.length) return;
    let removed = false;
    for (const d of this.list) {
      d.age += dt;
      if (d.age > DROP_LIFETIME) {
        d.n = 0;
        removed = true;
      }
    }
    if (++this.clock % 30 === 0) {
      mergeDrops(this.list);
      removed = true;
    }
    if (removed) this.list = this.list.filter((d) => d.n > 0);
  }

  /** 플레이어 주변(reach m)의 더미 중 가장 가까운 것 */
  nearestDrop(p: PlayerState, reach = CONFIG.player.pickupReach): Drop | null {
    let best: Drop | null = null;
    let bd = reach;
    for (const d of this.list) {
      const dist = Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z);
      if (dist < bd) {
        bd = dist;
        best = d;
      }
    }
    return best;
  }

  /** 가까이(reach m) 바닥에 있는 이 기본 아이템의 개수 (제작에 쓸 수 있다) */
  groundCount(p: PlayerState, item: number, reach = CRAFT_REACH): number {
    let n = 0;
    for (const d of this.list) if (d.n > 0 && baseOf(d.item) === item && Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z) <= reach) n += d.n;
    return n;
  }

  /** 가까운 바닥 더미에서 n 개를 가져간다 (가까운 것부터). 가져간 기록을 돌려준다 */
  takeGround(p: PlayerState, item: number, n: number, reach = CRAFT_REACH): { drop: Drop; n: number }[] {
    const out: { drop: Drop; n: number }[] = [];
    const near = this.list.filter((d) => d.n > 0 && baseOf(d.item) === item && Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z) <= reach).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    for (const d of near) {
      if (n <= 0) break;
      const t = Math.min(d.n, n);
      d.n -= t;
      n -= t;
      out.push({ drop: d, n: t });
    }
    this.list = this.list.filter((d) => d.n > 0 || out.some((o) => o.drop === d));
    return out;
  }

  /** 다 가져가 비어 버린 더미를 치운다 */
  prune(): void {
    this.list = this.list.filter((d) => d.n > 0);
  }

  /** takeGround 로 가져간 것을 바닥에 되돌린다 */
  giveBack(taken: { drop: Drop; n: number }[]): void {
    for (const t of taken) {
      t.drop.n += t.n;
      if (!this.list.includes(t.drop)) this.list.push(t.drop);
    }
  }

  /** 플레이어 가까이(reach m)의 더미 목록, 가까운 순서 */
  nearby(p: PlayerState, reach = CONFIG.player.pickupReach): { drop: Drop; dist: number }[] {
    const out: { drop: Drop; dist: number }[] = [];
    for (const d of this.list) {
      const dist = Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z);
      if (dist <= reach) out.push({ drop: d, dist });
    }
    return out.sort((a, b) => a.dist - b.dist);
  }

  /** 더미 하나에서 n 개(기본 전부)를 줍는다. 무게 한도까지만 들어간다. 주운 개수 */
  pickup(p: PlayerState, dropId: number, n = Infinity): { got: number; text: string } {
    const d = this.list.find((x) => x.id === dropId);
    if (!d || d.n <= 0) return { got: 0, text: '이미 사라졌다' };
    if (Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z) > CONFIG.player.pickupReach + 0.5) return { got: 0, text: '너무 멀다' };
    const got = this.sim.inventoryOf(p).add(d.item, Math.min(d.n, Math.floor(n)));
    if (got <= 0) return { got: 0, text: '더는 들 수 없다 (최대 무게)' };
    d.n -= got;
    if (d.n <= 0) this.list = this.list.filter((x) => x !== d);
    return { got, text: '' };
  }

  /**
   * 주변 더미를 줍는다. 담을 자리가 모자라면 들어가는 만큼만 줍고 나머지는 바닥에 남는다.
   * 주운 것과 못 담은 것을 돌려준다.
   */
  collectDrops(p: PlayerState, reach = CONFIG.player.pickupReach): { picked: [number, number][]; left: number } {
    const inv = this.sim.inventoryOf(p);
    const picked: [number, number][] = [];
    let left = 0;
    for (const d of this.list) {
      if (Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z) > reach) continue;
      const got = inv.add(d.item, d.n);
      if (got > 0) {
        d.n -= got;
        picked.push([d.item, got]);
      }
      left += d.n;
    }
    this.list = this.list.filter((d) => d.n > 0);
    return { picked, left };
  }

  /** 방향을 가장 가까운 동서남북 축으로 맞춘다 (쓰러진 줄기가 축에 정렬되어 월드 블록으로 다시 굳을 수 있게) */
}
