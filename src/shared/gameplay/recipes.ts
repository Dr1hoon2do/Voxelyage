/**
 * 제작 레시피 레지스트리와 제작 규칙. 레시피 데이터는 content/recipes.ts 에 있다.
 *
 * station: 어디서 만드는가. 'hand' 는 어디서든(맨손), 나머지는 해당 제작대 근처에서만 (제작대 블록이 생기면 연결한다).
 * 제작은 전부 아니면 전무다: 재료가 모자라거나 결과물이 들어갈 자리가 없으면 가방은 그대로다.
 */
import { ITEMS } from './itemRegistry';
import type { Inventory } from './items';
import { baseOf } from './batch';
import type { ToolClass } from '../world/materials';

export type Station = 'hand' | 'stove' | 'workbench' | 'forge' | 'loom';

export interface Recipe {
  id: string;
  name: string;
  station: Station;
  /** [아이템, 개수] */
  inputs: [number, number][];
  output: [number, number];
  /** 가방에 이 분류의 도구가 있어야 한다 (도끼로 판자를 켜는 식) */
  needTool?: ToolClass;
  /** 만드는 데 걸리는 시간 (초). 없으면 기본 3초 */
  seconds?: number;
  /** 제작 창의 하위 분류 (content/recipes.ts 의 CAT) */
  cat: string;
  /**
   * 같은 물건을 재료만 바꿔 만드는 레시피 묶음. 제작 창에서는 묶음 하나가 한 줄로 보이고, 그 안에서 재료(label)를 고른다.
   * 레시피 자체는 그대로 따로 있다 (id 마다 한 가지 재료 조합).
   */
  group?: { id: string; name: string; label: string };
}

export const RECIPES: Recipe[] = [];

export function defineRecipe(r: Recipe): Recipe {
  if (RECIPES.some((x) => x.id === r.id)) throw new Error(`레시피 id ${r.id} 가 겹칩니다`);
  for (const [item] of [...r.inputs, r.output]) if (!ITEMS[item]) throw new Error(`레시피 ${r.id}: 없는 아이템 ${item}`);
  RECIPES.push(r);
  return r;
}

export const recipesFor = (station: Station): Recipe[] => RECIPES.filter((r) => r.station === station);

export type CraftCheck = { ok: true } | { ok: false; reason: 'missing' | 'full' | 'station' | 'tool'; missing?: [number, number][] };

/** 만들 수 있나 (가방은 바꾸지 않는다) */
export function canCraft(inv: Inventory, r: Recipe): CraftCheck {
  if (r.needTool && !inv.holdable().some((k) => ITEMS[baseOf(k)]?.tool === r.needTool)) return { ok: false, reason: 'tool' };
  const missing = r.inputs.filter(([item, n]) => inv.count(item) < n);
  if (missing.length) return { ok: false, reason: 'missing', missing };
  // 재료를 꺼낸 뒤에 결과물이 들어가는지 시험한다 (재료가 빠지면 자리가 나는 경우가 있다)
  const snap = inv.snapshot();
  for (const [item, n] of r.inputs) inv.remove(item, n);
  const fits = inv.add(r.output[0], r.output[1]) >= r.output[1];
  inv.restore(snap);
  return fits ? { ok: true } : { ok: false, reason: 'full' };
}

/** 만든다. 재료를 쓰고 결과물을 가방에 넣는다. 못 만들면 아무것도 바꾸지 않는다 */
export function craft(inv: Inventory, r: Recipe): CraftCheck {
  const c = canCraft(inv, r);
  if (!c.ok) return c;
  for (const [item, n] of r.inputs) inv.remove(item, n);
  inv.add(r.output[0], r.output[1]);
  return c;
}
