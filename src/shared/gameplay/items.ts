/**
 * 아이템과 인벤토리 (좀보이드식 무게 소지).
 *  - 모든 아이템은 질량(kg)을 가지고, 종류 수와 상관없이 무게에 비례해 짐이 된다.
 *  - 가방은 용량(담을 수 있는 실제 질량)과 '무게 감소율'을 가진다. 착용한 가방 안의 물건은
 *    (1 - 감소율)만큼만 몸에 부담이 된다. 착용하지 않은 가방은 전부 그대로 무겁다.
 *  - 짐이 무거우면 걷는 속도와 점프가 줄고, 한 칸을 놓으려면 정해진 개수의 재료가 필요하다.
 *  - 아이템 질량은 게임 규모에 맞춘 값이다. 흙·돌은 한 칸이 2개(약 36kg)로, 현실의 1.5톤이 아니다.
 */
import { CONFIG } from '../core/config';
import './content/items'; // 아이템 정의를 레지스트리에 올린다
import { Item } from './content/itemIds';
import { ITEMS, ITEM_FOR_BLOCK, defineItem, type ItemDef } from './itemRegistry';
import type { ToolClass } from '../world/materials';
import type { WorldClock } from '../systems/worldClock';
import { baseOf, batchKey, isBatchKey, stampOf } from './batch';

export { ITEMS, ITEM_FOR_BLOCK, Item, defineItem };
export type { ItemDef };


export type Contents = Record<number, number>;
export interface Bag {
  item: number;
  contents: Contents;
  worn: boolean;
  /** 보존통: 마지막으로 시간을 맞춘 게임 시간 수와 아직 반영하지 못한 소수 부분 (SpoilageSystem) */
  at?: number;
  slow?: number;
}

const massOf = (c: Contents): number => {
  let m = 0;
  for (const k in c) m += ITEMS[k].mass * c[k];
  return m;
};

/** 같은 곳에 들어갈 수 있는지 시험할 때 쓰는 복사 */
const clone = (c: Contents): Contents => ({ ...c });

export class Inventory {
  /** 월드 시계. 있으면 유통기한이 있는 아이템을 담을 때 '만든 시각'(지금)을 적는다. 저장되지 않는다 */
  clock: WorldClock | null = null;
  pockets: Contents = {};
  bags: Bag[] = [];
  /** 손에 든 아이템 (0 = 맨손) */
  held = 0;

  /* ---------------- 무게 ---------------- */
  pocketsMass(): number {
    return massOf(this.pockets);
  }
  bagContentsMass(b: Bag): number {
    return massOf(b.contents);
  }
  worn(): Bag | undefined {
    return this.bags.find((b) => b.worn);
  }

  /** 가방 감소율을 빼지 않은 실제 짐 무게(kg). 구조물을 누르는 하중 계산용 */
  totalMass(): number {
    let w = this.pocketsMass();
    for (const b of this.bags) w += ITEMS[b.item].mass + this.bagContentsMass(b);
    return w;
  }

  /** 몸이 느끼는 총 무게(kg): 가방 무게 감소율 반영 */
  effectiveWeight(): number {
    let w = this.pocketsMass();
    for (const b of this.bags) {
      const d = ITEMS[b.item];
      const inner = this.bagContentsMass(b);
      w += d.mass + (b.worn ? inner * (1 - (d.reduction ?? 0)) : inner);
    }
    return w;
  }

  /** 짐 때문에 줄어드는 속도 배율 (편한 한도까지 1, 최대 한도에서 0.35) */
  speedMul(): number {
    const C = CONFIG.inventory;
    const w = this.effectiveWeight();
    if (w <= C.comfort) return 1;
    return Math.max(0.35, 1 - (0.65 * (w - C.comfort)) / (C.maxWeight - C.comfort));
  }
  jumpMul(): number {
    return Math.max(0.5, 0.5 + 0.5 * this.speedMul());
  }

  /* ---------------- 담기 ---------------- */
  private containers(prefer: 'pockets' | 'bag'): { cap: number; contents: Contents }[] {
    const list: { cap: number; contents: Contents }[] = [];
    const pockets = { cap: CONFIG.inventory.pockets, contents: this.pockets };
    const w = this.worn();
    const bagC = w ? { cap: ITEMS[w.item].capacity ?? 0, contents: w.contents } : null;
    if (prefer === 'bag') {
      if (bagC) list.push(bagC);
      list.push(pockets);
    } else {
      list.push(pockets);
      if (bagC) list.push(bagC);
    }
    for (const b of this.bags) if (!b.worn) list.push({ cap: ITEMS[b.item].capacity ?? 0, contents: b.contents });
    return list;
  }

  /** 상하는 음식은 보존통(통 등)을 먼저 쓴다 */
  private containersFor(d: { shelfLife?: number; kind: string }): { cap: number; contents: Contents }[] {
    const base = this.containers(d.kind === 'tool' ? 'pockets' : 'bag');
    if (!d.shelfLife) return base;
    const keep: { cap: number; contents: Contents }[] = [];
    for (const b of this.bags) if ((ITEMS[b.item].preserve ?? 1) > 1) keep.push({ cap: ITEMS[b.item].capacity ?? 0, contents: b.contents });
    return [...keep, ...base.filter((c) => !keep.includes(c) && !keep.some((k) => k.contents === c.contents))];
  }

  /** 이 아이템을 몇 개까지 더 담을 수 있나 */
  room(item: number): number {
    const m = ITEMS[item].mass;
    let n = 0;
    for (const c of this.containers('bag')) n += Math.max(0, Math.floor((c.cap - massOf(c.contents) + 1e-9) / m));
    return n;
  }

  /** 가능한 만큼 담고 담은 개수를 돌려준다. 도구는 주머니, 재료는 착용한 가방을 먼저 쓴다 */
  add(item: number, units: number): number {
    const d = ITEMS[item];
    if (d.kind === 'container') {
      this.bags.push({ item, contents: {}, worn: d.reduction !== undefined && !this.worn() }); // 통 같은 가방은 몸에 매지 않는다
      return 1;
    }
    // 유통기한이 있는 새 아이템은 만든 시각을 키에 적는다 (이미 배치 키면 그대로: 줍기·거래로 옮겨도 나이가 이어진다)
    const key = !isBatchKey(item) && d.shelfLife && this.clock ? batchKey(item, this.clock.hourStamp) : item;
    let left = units;
    for (const c of this.containersFor(d)) {
      if (left <= 0) break;
      const fit = Math.min(left, Math.max(0, Math.floor((c.cap - massOf(c.contents) + 1e-9) / d.mass)));
      if (fit > 0) {
        c.contents[key] = (c.contents[key] ?? 0) + fit;
        left -= fit;
      }
    }
    return units - left;
  }

  /** 여러 아이템이 모두 들어가면 담고 true, 하나라도 안 들어가면 아무것도 바꾸지 않고 false */
  addAll(list: [number, number][]): boolean {
    const snap = this.snapshot();
    for (const [item, units] of list) {
      if (this.add(item, units) < units) {
        this.restore(snap);
        return false;
      }
    }
    return true;
  }

  fitsAll(list: [number, number][]): boolean {
    const snap = this.snapshot();
    const ok = list.every(([item, units]) => this.add(item, units) >= units);
    this.restore(snap);
    return ok;
  }

  /** 기본 id 로 물으면 만든 시각이 다른 더미를 모두 합치고, 배치 키로 물으면 그 더미만 센다 */
  count(item: number): number {
    if (isBatchKey(item)) return this.countExact(item);
    let n = 0;
    const scan = (c: Contents) => {
      for (const k in c) if (baseOf(Number(k)) === item) n += c[k];
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    return n;
  }
  private countExact(key: number): number {
    let n = this.pockets[key] ?? 0;
    for (const b of this.bags) n += b.contents[key] ?? 0;
    return n;
  }

  /** 이 기본 id 를 담고 있는 키들, 오래된(상하기 쉬운) 것부터 */
  keysOf(base: number): number[] {
    const set = new Set<number>();
    const scan = (c: Contents) => {
      for (const k in c) if (c[k] > 0 && baseOf(Number(k)) === base) set.add(Number(k));
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    return [...set].sort((a, b) => stampOf(a) - stampOf(b));
  }

  /** 모든 칸에서 키 from 의 더미를 키 to 로 바꾼다 (상한 음식 → 썩은 음식 등). 바꾼 개수 */
  convert(from: number, to: number): number {
    let n = 0;
    const one = (c: Contents) => {
      const v = c[from];
      if (!v) return;
      delete c[from];
      c[to] = (c[to] ?? 0) + v;
      n += v;
      if (this.held === from) this.held = to;
    };
    one(this.pockets);
    for (const b of this.bags) one(b.contents);
    return n;
  }
  has(item: number, units = 1): boolean {
    if (ITEMS[item].kind === 'container') return this.bags.some((b) => b.item === item);
    return this.count(item) >= units;
  }

  /** 모두 있으면 꺼내고 true (없으면 아무것도 바꾸지 않는다) */
  remove(item: number, units: number): boolean {
    if (this.count(item) < units) return false;
    let left = units;
    const takeFrom = (c: Contents, key: number) => {
      const have = c[key] ?? 0;
      const t = Math.min(have, left);
      if (t > 0) {
        c[key] = have - t;
        if (c[key] === 0) delete c[key];
        left -= t;
      }
    };
    // 기본 id 로 꺼내면 오래된 더미부터 쓴다
    const keys = isBatchKey(item) ? [item] : this.keysOf(item);
    for (const key of keys) {
      // 가방 쪽부터 비워 무게 부담을 먼저 줄인다
      for (const b of this.bags) takeFrom(b.contents, key);
      takeFrom(this.pockets, key);
    }
    if (this.held && this.count(this.held) === 0) this.held = 0;
    return true;
  }

  /* ---------------- 가방 착용 ---------------- */
  wear(index: number): void {
    this.bags.forEach((b, i) => (b.worn = i === index));
  }
  unwear(): void {
    for (const b of this.bags) b.worn = false;
  }

  /** 가방 안 → 주머니 등으로 옮기기 (UI): 이동처가 가득 차면 아무것도 안 한다 */
  move(item: number, units: number, from: 'pockets' | number, to: 'pockets' | number): boolean {
    const src = from === 'pockets' ? this.pockets : this.bags[from]?.contents;
    const dstBag = to === 'pockets' ? null : this.bags[to];
    const dst = to === 'pockets' ? this.pockets : dstBag?.contents;
    if (!src || !dst || (src[item] ?? 0) < units) return false;
    const cap = to === 'pockets' ? CONFIG.inventory.pockets : ITEMS[dstBag!.item].capacity ?? 0;
    if (massOf(dst) + ITEMS[item].mass * units > cap + 1e-9) return false;
    src[item] -= units;
    if (src[item] === 0) delete src[item];
    dst[item] = (dst[item] ?? 0) + units;
    return true;
  }

  /* ---------------- 보기 ---------------- */
  /** 손에 들 수 있는 아이템(도구, 재료)을 id 순서로 */
  holdable(): number[] {
    const set = new Set<number>();
    const scan = (c: Contents) => {
      for (const k in c) if (ITEMS[k].kind !== 'container' && c[k] > 0) set.add(Number(k));
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    return [...set].sort((a, b) => a - b);
  }

  /** 손에 든 도구 (없으면 맨손) */
  tool(): { cls: ToolClass; quality: number } {
    const d = this.held ? ITEMS[this.held] : undefined;
    if (d && d.kind === 'tool' && this.has(d.id)) return { cls: d.tool!, quality: d.quality ?? 1 };
    return { cls: 'hand', quality: 1 };
  }

  /* ---------------- 저장 ---------------- */
  snapshot(): { pockets: Contents; bags: Bag[]; held: number } {
    return {
      pockets: clone(this.pockets),
      bags: this.bags.map((b) => ({ item: b.item, contents: clone(b.contents), worn: b.worn, at: b.at, slow: b.slow })),
      held: this.held,
    };
  }
  restore(s: { pockets: Contents; bags: Bag[]; held: number }): void {
    this.pockets = clone(s.pockets);
    this.bags = s.bags.map((b) => ({ item: b.item, contents: clone(b.contents), worn: b.worn, at: b.at, slow: b.slow }));
    this.held = s.held;
  }
  static from(s: { pockets: Contents; bags: Bag[]; held: number }): Inventory {
    const inv = new Inventory();
    inv.restore(s);
    return inv;
  }
}

/** 새 게임 시작 키트: 도구 셋과 빈 배낭 (재료는 직접 캐서 모은다) */
export function starterKit(clock: WorldClock | null = null): Inventory {
  const inv = new Inventory();
  inv.clock = clock;
  inv.add(Item.Backpack, 1);
  inv.add(Item.Shovel, 1);
  inv.add(Item.Axe, 1);
  inv.add(Item.Pickaxe, 1);
  inv.held = Item.Axe;
  return inv;
}

/** 새 게임에서 시작 키트에 더해 주는 보급품: 낚싯대, 첫 이틀을 버틸 식량, 약간의 금화 */
export function provisions(inv: Inventory): void {
  inv.add(Item.FishingRod, 1);
  inv.add(Item.SmokedFish, 4);
  inv.add(Item.Coin, 60);
}
