/**
 * SpoilageSystem — 유통기한이 지난 음식을 '썩은 음식'으로 바꾼다.
 * 나이는 월드 시계(지금 − 만든 시각)로 계산하므로, 아이템마다 시간을 줄이지 않는다. 가끔 훑어서 지난 것만 바꾼다.
 */
import { stampOf, isBatchKey, batchKey } from '../gameplay/batch';
import { remaining } from '../gameplay/freshness';
import { ITEMS } from '../gameplay/items';
import { Item } from '../gameplay/content/itemIds';
import type { Inventory } from '../gameplay/items';
import type { Sim } from '../sim';

const SWEEP_EVERY = 1; // 초

export class SpoilageSystem {
  private t = 0;

  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    this.t += dt;
    if (this.t < SWEEP_EVERY) return;
    this.t = 0;
    this.sweep();
  }

  /** 지금 즉시 한 번 훑는다 (테스트·불러오기 직후). 바뀐 더미 수 */
  sweep(): number {
    const now = this.sim.clock.hourStamp;
    let changed = 0;
    for (const inv of this.sim.inventories.values()) changed += this.sweepInventory(inv, now);
    for (const d of this.sim.drops) {
      if (isBatchKey(d.item) && remaining(d.item, now) === 0) {
        d.item = this.spoiledOf(d.item);
        changed++;
      }
    }
    return changed;
  }

  private spoiledOf(key: number): number {
    return ITEMS[key].rotsInto ?? Item.Rotten;
  }

  /** 보존통 안의 음식은 시간이 덜 흐른 것처럼: 만든 시각을 흐른 시간의 (1 − 1/배율) 만큼 뒤로 민다 */
  private preserve(inv: Inventory, now: number): void {
    for (const b of inv.bags) {
      const p = ITEMS[b.item].preserve ?? 1;
      if (p <= 1) continue;
      const last = b.at ?? now;
      b.at = now;
      const slow = (b.slow ?? 0) + Math.max(0, now - last) * (1 - 1 / p);
      const shift = Math.floor(slow);
      b.slow = slow - shift;
      if (shift <= 0) continue;
      for (const k of Object.keys(b.contents).map(Number)) {
        if (!isBatchKey(k)) continue;
        const n = batchKey(ITEMS[k].id, Math.min(now, stampOf(k) + shift));
        if (n === k) continue;
        b.contents[n] = (b.contents[n] ?? 0) + b.contents[k];
        delete b.contents[k];
        if (inv.held === k) inv.held = n;
      }
    }
  }

  private sweepInventory(inv: Inventory, now: number): number {
    this.preserve(inv, now);
    let changed = 0;
    const keys = new Set<number>();
    const scan = (c: Record<number, number>) => {
      for (const k in c) if (isBatchKey(Number(k))) keys.add(Number(k));
    };
    scan(inv.pockets);
    for (const b of inv.bags) scan(b.contents);
    for (const k of keys) {
      if (remaining(k, now) === 0) {
        inv.convert(k, this.spoiledOf(k));
        changed++;
      }
    }
    return changed;
  }
}

export { stampOf, batchKey };
