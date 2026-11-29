/**
 * Merchant — 상인의 장부: 재고, 재입고, 가격.
 * 재입고는 월드 시계의 날짜(clock.day)가 바뀐 만큼 일어나므로, 플레이어가 멀리 가 있어도 시간이 간 만큼 채워진다.
 * 가격은 아이템 기본 가격(ItemDef.value)에 상인의 배율과 신선도 배율을 곱한다.
 */
import { ITEMS } from '../gameplay/items';
import { stageOf, type Stage } from '../gameplay/freshness';
import { baseOf } from '../gameplay/batch';
import type { MerchantDef } from './kinds';

/** 팔 때 신선도에 따른 값 배율 */
const QUALITY: Record<Stage, number> = { lasting: 1, fresh: 1, aging: 0.8, stale: 0.4, rotten: 0 };
const MAX_CATCHUP_DAYS = 6; // 오래 비워 둬도 한 번에 이만큼만 채운다

export interface MerchantSnapshot {
  stock: Record<number, number>;
  lastDay: number;
}

export class Merchant {
  stock: Record<number, number> = {};
  lastDay: number;

  constructor(
    readonly def: MerchantDef,
    day: number,
  ) {
    this.lastDay = day;
    for (const w of def.wares) this.stock[w.item] = Math.ceil(w.max * 0.6); // 처음에는 6할쯤 쌓여 있다
  }

  /** 월드 시계의 날짜가 바뀐 만큼 채운다 */
  restock(day: number): void {
    const days = Math.min(MAX_CATCHUP_DAYS, day - this.lastDay);
    this.lastDay = Math.max(this.lastDay, day);
    if (days <= 0) return;
    for (const w of this.def.wares) this.stock[w.item] = Math.min(w.max, (this.stock[w.item] ?? 0) + w.restock * days);
  }

  /** 이 아이템 1개를 살 때 값 (금화). 팔지 않으면 0 */
  buyPrice(item: number): number {
    const v = ITEMS[item]?.value;
    if (!v || !this.def.wares.some((w) => w.item === item)) return 0;
    return Math.max(1, Math.ceil(v * this.def.sellMarkup));
  }

  /** 플레이어의 이 더미 1개를 사 줄 때 값 (금화). 사지 않으면 0. key 는 배치 키여도 된다 */
  sellPrice(key: number, nowHour: number): number {
    const v = ITEMS[key]?.value;
    if (!v) return 0;
    if (this.def.buys && !this.def.buys.includes(baseOf(key))) return 0;
    return Math.floor(v * this.def.buyRate * QUALITY[stageOf(key, nowHour)]);
  }

  /** 상인이 사 준 물건이 재고 품목이면 재고로 쌓는다 (유통기한 있는 것은 팔 때 새로 신선해지므로 그대로 센다) */
  take(key: number, n: number): void {
    const base = baseOf(key);
    if (this.def.wares.some((w) => w.item === base)) this.stock[base] = (this.stock[base] ?? 0) + n;
  }

  snapshot(): MerchantSnapshot {
    return { stock: { ...this.stock }, lastDay: this.lastDay };
  }
  restore(s: MerchantSnapshot): void {
    this.stock = { ...s.stock };
    this.lastDay = s.lastDay;
  }
}
