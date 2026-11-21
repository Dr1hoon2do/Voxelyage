/**
 * 아이템과 인벤토리 (좀보이드식 무게 소지).
 *  - 모든 아이템은 질량(kg)을 가지고, 종류 수와 상관없이 무게에 비례해 짐이 된다.
 *  - 가방은 용량(담을 수 있는 실제 질량)과 '무게 감소율'을 가진다. 착용한 가방 안의 물건은
 *    (1 - 감소율)만큼만 몸에 부담이 된다. 착용하지 않은 가방은 전부 그대로 무겁다.
 *  - 짐이 무거우면 걷는 속도와 점프가 줄고, 한 칸을 놓으려면 정해진 개수의 재료가 필요하다.
 *  - 아이템 질량은 게임 규모에 맞춘 값이다. 흙·돌은 한 칸이 2개(약 36kg)로, 현실의 1.5톤이 아니다.
 */
import { Block } from './blocks';
import { CONFIG } from './config';
import type { ToolClass } from './materials';

export const Item = {
  Dirt: 1,
  Sand: 2,
  Stone: 3,
  Plank: 4,
  Log: 5,
  Leaves: 6,
  Cloth: 7,
  Helm: 8,
  Lamp: 9,
  Shovel: 20,
  Axe: 21,
  Pickaxe: 22,
  Backpack: 30,
} as const;

export interface ItemDef {
  id: number;
  name: string;
  /** 하나(1개)의 질량 kg */
  mass: number;
  kind: 'material' | 'tool' | 'container';
  hex: number;
  /** 재료: 놓을 수 있는 블록과 한 칸에 필요한 개수 */
  block?: number;
  perBlock?: number;
  /** 도구 */
  tool?: ToolClass;
  quality?: number;
  /** 가방 */
  capacity?: number;
  reduction?: number;
}

export const ITEMS: Record<number, ItemDef> = {};
const def = (d: ItemDef) => (ITEMS[d.id] = d);
def({ id: Item.Dirt, name: '흙', mass: 18, kind: 'material', hex: 0x8b5a2b, block: Block.Dirt, perBlock: 2 });
def({ id: Item.Sand, name: '모래', mass: 20, kind: 'material', hex: 0xe0d08a, block: Block.Sand, perBlock: 2 });
def({ id: Item.Stone, name: '돌', mass: 15, kind: 'material', hex: 0x7d7d80, block: Block.Stone, perBlock: 2 });
def({ id: Item.Plank, name: '판자', mass: 18, kind: 'material', hex: 0xb8854a, block: Block.Planks, perBlock: 1 });
def({ id: Item.Log, name: '통나무', mass: 40, kind: 'material', hex: 0x6b4a2a, block: Block.Log, perBlock: 1 });
def({ id: Item.Leaves, name: '잎', mass: 2, kind: 'material', hex: 0x3f8a2e, block: Block.Leaves, perBlock: 1 });
def({ id: Item.Cloth, name: '돛천', mass: 3, kind: 'material', hex: 0xece4cf, block: Block.Sail, perBlock: 1 });
def({ id: Item.Helm, name: '조타륜', mass: 13, kind: 'material', hex: 0x8a5a2e, block: Block.Helm, perBlock: 1 });
def({ id: Item.Lamp, name: '등불', mass: 3, kind: 'material', hex: 0xffd36a, block: Block.Lamp, perBlock: 1 });
def({ id: Item.Shovel, name: '삽', mass: 3, kind: 'tool', hex: 0x9aa7b0, tool: 'shovel', quality: 1 });
def({ id: Item.Axe, name: '도끼', mass: 2.5, kind: 'tool', hex: 0xb86b3a, tool: 'axe', quality: 1 });
def({ id: Item.Pickaxe, name: '곡괭이', mass: 4, kind: 'tool', hex: 0x6f7c86, tool: 'pick', quality: 1 });
def({ id: Item.Backpack, name: '배낭', mass: 1.5, kind: 'container', hex: 0x4d6b4a, capacity: 50, reduction: 0.45 });

/** 블록 → 놓을 수 있는 재료 아이템 */
export const ITEM_FOR_BLOCK: Record<number, number> = {};
for (const d of Object.values(ITEMS)) if (d.block !== undefined) ITEM_FOR_BLOCK[d.block] = d.id;

export type Contents = Record<number, number>;
export interface Bag {
  item: number;
  contents: Contents;
  worn: boolean;
}

const massOf = (c: Contents): number => {
  let m = 0;
  for (const k in c) m += ITEMS[k].mass * c[k];
  return m;
};

/** 같은 곳에 들어갈 수 있는지 시험할 때 쓰는 복사 */
const clone = (c: Contents): Contents => ({ ...c });

export class Inventory {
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
      this.bags.push({ item, contents: {}, worn: !this.worn() });
      return 1;
    }
    let left = units;
    for (const c of this.containers(d.kind === 'tool' ? 'pockets' : 'bag')) {
      if (left <= 0) break;
      const fit = Math.min(left, Math.max(0, Math.floor((c.cap - massOf(c.contents) + 1e-9) / d.mass)));
      if (fit > 0) {
        c.contents[item] = (c.contents[item] ?? 0) + fit;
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

  count(item: number): number {
    let n = this.pockets[item] ?? 0;
    for (const b of this.bags) n += b.contents[item] ?? 0;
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
    const takeFrom = (c: Contents) => {
      const have = c[item] ?? 0;
      const t = Math.min(have, left);
      if (t > 0) {
        c[item] = have - t;
        if (c[item] === 0) delete c[item];
        left -= t;
      }
    };
    // 가방 쪽부터 비워 무게 부담을 먼저 줄인다
    for (const b of this.bags) takeFrom(b.contents);
    takeFrom(this.pockets);
    if (this.held === item && this.count(item) === 0) this.held = 0;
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
      bags: this.bags.map((b) => ({ item: b.item, contents: clone(b.contents), worn: b.worn })),
      held: this.held,
    };
  }
  restore(s: { pockets: Contents; bags: Bag[]; held: number }): void {
    this.pockets = clone(s.pockets);
    this.bags = s.bags.map((b) => ({ item: b.item, contents: clone(b.contents), worn: b.worn }));
    this.held = s.held;
  }
  static from(s: { pockets: Contents; bags: Bag[]; held: number }): Inventory {
    const inv = new Inventory();
    inv.restore(s);
    return inv;
  }
}

/** 새 게임 시작 키트: 도구 셋과 빈 배낭 (재료는 직접 캐서 모은다) */
export function starterKit(): Inventory {
  const inv = new Inventory();
  inv.add(Item.Backpack, 1);
  inv.add(Item.Shovel, 1);
  inv.add(Item.Axe, 1);
  inv.add(Item.Pickaxe, 1);
  inv.held = Item.Axe;
  return inv;
}
