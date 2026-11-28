/**
 * 개별 아이템(인스턴스): 도구처럼 하나하나 부품과 내구도가 다르거나, 물통처럼 안에 담긴 것이 다른 아이템.
 *
 * 인벤토리는 아이템별 개수만 저장한다. 개별 아이템은 그 틀을 그대로 쓰기 위해 '고유 키'를 가진다:
 *   키 = INSTANCE_BASE + 일련번호 × BATCH_SPAN + 기본 아이템 id
 * 키가 고유하니 개수는 언제나 1이고 서로 합쳐지지 않는다. 기본 id 는 baseOf(key)로 알 수 있어서
 * ITEMS[key] 조회, 줍기·버리기·거래·보관이 유통기한 키와 같은 길로 동작한다.
 * 부품·내구도·담긴 양은 키가 아니라 ItemStore 에 있다 (Sim 이 하나를 가진다).
 */
import { BATCH_SPAN, baseOf } from './batch';
import { ITEMS } from './itemRegistry';
import { TOOL_KINDS, computeToolStats, type ToolParts } from './toolParts';

/** 이 값 이상인 키는 개별 아이템이다 (유통기한 키는 이보다 훨씬 작다) */
export const INSTANCE_BASE = 1_000_000_000;
export const isInstanceKey = (key: number): boolean => key >= INSTANCE_BASE;

/** 일련번호는 프로세스 안에서 겹치지 않게 하나로 센다 (인벤토리끼리 아이템이 옮겨 다녀도 키가 안 겹친다) */
let serial = 1;
const keyOf = (base: number, n: number): number => INSTANCE_BASE + n * BATCH_SPAN + base;
const serialOf = (key: number): number => Math.floor((key - INSTANCE_BASE) / BATCH_SPAN);

/** 담긴 액체 (물통): 마실 수 있는 물과 오염된 물(바닷물)만 구분한다 */
export interface Fluid {
  kind: 'fresh' | 'salt';
  ml: number;
}

export interface ItemInstance {
  key: number;
  base: number;
  /** 도구: 부품 */
  parts?: ToolParts;
  /** 도구: 내구도와 부품에서 계산한 능력치 */
  durability: number;
  maxDurability: number;
  damage: number;
  strength: number;
  hardness: number;
  /** 물통 */
  fluid?: Fluid;
}

export interface ItemInstanceSnapshot {
  key: number;
  base: number;
  parts?: ToolParts;
  durability: number;
  fluid?: Fluid;
}

/** 현재 일련번호 (이 번호 이후에 만든 것을 지우는 데 쓴다) */
export const instanceMark = (): number => serial;

export class ItemStore {
  private readonly map = new Map<number, ItemInstance>();

  get(key: number): ItemInstance | undefined {
    return this.map.get(key);
  }
  has(key: number): boolean {
    return this.map.has(key);
  }
  get size(): number {
    return this.map.size;
  }
  keys(): IterableIterator<number> {
    return this.map.keys();
  }

  /** 부품으로 새 도구를 만든다 (내구도는 가득) */
  createTool(base: number, parts: ToolParts): ItemInstance {
    const kind = TOOL_KINDS[base];
    if (!kind) throw new Error(`도구가 아닌 아이템 ${base}`);
    const s = computeToolStats(kind, parts);
    const inst: ItemInstance = { key: keyOf(base, serial++), base, parts: { ...parts }, durability: s.durability, maxDurability: s.durability, damage: s.damage, strength: s.strength, hardness: s.hardness };
    this.map.set(inst.key, inst);
    return inst;
  }

  /** 부품을 정해 주지 않고 만들 때: 기본 부품으로 만든 도구, 도구가 아니면 빈 개별 아이템(물통 등) */
  createDefault(base: number): ItemInstance {
    const kind = TOOL_KINDS[base];
    if (kind) return this.createTool(base, kind.defaults);
    const inst: ItemInstance = { key: keyOf(base, serial++), base, durability: 0, maxDurability: 0, damage: 0, strength: 0, hardness: 0 };
    this.map.set(inst.key, inst);
    return inst;
  }

  /** 다른 저장소에 있던 것을 그대로 가져온다 (인벤토리를 Sim 에 붙일 때) */
  adopt(inst: ItemInstance): void {
    this.map.set(inst.key, inst);
  }

  delete(key: number): void {
    this.map.delete(key);
  }

  /** mark(instanceMark 값) 이후에 만든 것을 모두 지운다 (담기에 실패해서 되돌릴 때) */
  deleteSince(mark: number): void {
    for (const key of [...this.map.keys()]) if (serialOf(key) >= mark) this.map.delete(key);
  }

  /** 이 개별 아이템의 질량(kg): 기본 질량 + 담긴 액체(1ml = 1g) */
  massOf(key: number): number {
    const inst = this.map.get(key);
    const base = ITEMS[baseOf(key)]?.mass ?? 0;
    return base + (inst?.fluid ? inst.fluid.ml / 1000 : 0);
  }

  /** 내구도 비율 0~1 (내구도가 없는 것은 null) */
  durabilityRatio(key: number): number | null {
    const inst = this.map.get(key);
    return inst && inst.maxDurability > 0 ? Math.max(0, inst.durability / inst.maxDurability) : null;
  }

  /** 내구도를 amount 만큼 늘린다 (수리). 최대를 넘지 않는다. 실제로 늘어난 양 */
  repair(key: number, amount: number): number {
    const inst = this.map.get(key);
    if (!inst || inst.maxDurability <= 0 || amount <= 0) return 0;
    const before = inst.durability;
    inst.durability = Math.min(inst.maxDurability, inst.durability + amount);
    return inst.durability - before;
  }

  /** keep 에 든 키만 저장한다 (어디에도 없는 것은 버려진 것이다) */
  snapshot(keep: ReadonlySet<number>): ItemInstanceSnapshot[] {
    const out: ItemInstanceSnapshot[] = [];
    for (const inst of this.map.values()) {
      if (!keep.has(inst.key)) continue;
      out.push({ key: inst.key, base: inst.base, parts: inst.parts ? { ...inst.parts } : undefined, durability: inst.durability, fluid: inst.fluid ? { ...inst.fluid } : undefined });
    }
    return out;
  }

  /** 저장된 것을 되살린다. 능력치는 부품에서 다시 계산하고, 일련번호가 겹치지 않게 이어 센다 */
  restore(list: readonly ItemInstanceSnapshot[]): void {
    this.map.clear();
    for (const s of list) {
      const kind = TOOL_KINDS[s.base];
      const st = kind && s.parts ? computeToolStats(kind, s.parts) : null;
      this.map.set(s.key, {
        key: s.key,
        base: s.base,
        parts: s.parts ? { ...s.parts } : undefined,
        durability: s.durability,
        maxDurability: st?.durability ?? 0,
        damage: st?.damage ?? 0,
        strength: st?.strength ?? 0,
        hardness: st?.hardness ?? 0,
        fluid: s.fluid ? { ...s.fluid } : undefined,
      });
      serial = Math.max(serial, serialOf(s.key) + 1);
    }
  }
}
