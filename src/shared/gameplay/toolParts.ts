/**
 * 도구 부품: 도구는 머리, 손잡이, 로프(묶는 것), 접착제(선택)로 만든다. 부품 재료마다 능력치가 있고,
 * 도구의 능력치는 부품에서 계산한다. 도구 자체에는 티어가 없다.
 *
 *   머리      기본 피해(damage)와 경도 기여(hardness)
 *   손잡이    내구도(durability)
 *   로프      강도(strength)
 *   접착제    경도에 곱할 보너스(hardnessBonus, 0.5 = +50%)
 *
 * 도구의 강도와 경도는 쓸 때 도구가 닳는 양을 줄인다 (피해 계산은 블록과 같다: world/damage.ts).
 * 부품 재료와 도구 종류의 데이터는 content/parts.ts 에 있다.
 */
import type { ToolClass } from '../world/materials';

export type PartSlot = 'head' | 'handle' | 'lashing' | 'glue';
export const PART_SLOTS: readonly PartSlot[] = ['head', 'handle', 'lashing', 'glue'];
export const PART_SLOT_NAME: Record<PartSlot, string> = { head: '머리', handle: '손잡이', lashing: '로프', glue: '접착제' };

export interface PartDef {
  slot: PartSlot;
  damage?: number;
  hardness?: number;
  durability?: number;
  strength?: number;
  hardnessBonus?: number;
}

/** 부품 재료 아이템 id → 능력치 */
export const PARTS: Record<number, PartDef> = {};

export function definePart(item: number, def: PartDef): void {
  PARTS[item] = def;
}

/** 도구 한 자루를 이루는 부품 (접착제는 선택) */
export interface ToolParts {
  head: number;
  handle: number;
  lashing: number;
  glue?: number;
}

export interface ToolKind {
  /** 휘두르는 방식과 맞는 분류 (world/materials.ts 의 도구 종류) */
  cls: ToolClass;
  /** 머리 기본 피해에 곱하는 배율 (칼은 도끼보다 약하다) */
  damageFactor: number;
  /** 필수 부품 */
  required: PartSlot[];
  /** 부품을 정해 주지 않고 만들 때 쓰는 기본 부품 */
  defaults: ToolParts;
}

/** 도구 아이템 id → 종류 */
export const TOOL_KINDS: Record<number, ToolKind> = {};

export function defineToolKind(item: number, kind: ToolKind): void {
  TOOL_KINDS[item] = kind;
}

export interface ToolStats {
  damage: number;
  durability: number;
  strength: number;
  hardness: number;
}

/** 부품에서 도구 능력치를 계산한다 (모르는 부품이나 자리가 틀린 부품이면 오류) */
export function computeToolStats(kind: ToolKind, parts: ToolParts): ToolStats {
  const get = (slot: PartSlot, item: number | undefined): PartDef | undefined => {
    if (item === undefined) return undefined;
    const d = PARTS[item];
    if (!d || d.slot !== slot) throw new Error(`부품 ${item} 은 ${slot} 자리에 쓸 수 없다`);
    return d;
  };
  const head = get('head', parts.head);
  const handle = get('handle', parts.handle);
  const lashing = get('lashing', parts.lashing);
  const glue = get('glue', parts.glue);
  if (!head || !handle || !lashing) throw new Error('머리, 손잡이, 로프는 꼭 필요하다');
  return {
    damage: (head.damage ?? 0) * kind.damageFactor,
    durability: handle.durability ?? 0,
    strength: lashing.strength ?? 0,
    hardness: (head.hardness ?? 0) * (1 + (glue?.hardnessBonus ?? 0)),
  };
}

/** 이 부품들로 이 도구를 만들 수 있나. 안 되면 이유를 돌려준다 */
export function checkToolParts(kind: ToolKind, parts: Partial<ToolParts>): string | null {
  for (const slot of kind.required) {
    const item = parts[slot];
    if (item === undefined) return `${PART_SLOT_NAME[slot]}이(가) 필요하다`;
    if (PARTS[item]?.slot !== slot) return `${PART_SLOT_NAME[slot]} 자리에 맞지 않는 재료다`;
  }
  if (parts.glue !== undefined && PARTS[parts.glue]?.slot !== 'glue') return '접착제 자리에 맞지 않는 재료다';
  return null;
}
