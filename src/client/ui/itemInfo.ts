/** 아이템 표시용 도우미: 분류, 설명(마우스를 올리면 뜨는 글), 색 */
import { ITEMS, type Inventory } from '../../shared/gameplay/items';
import { baseOf } from '../../shared/gameplay/batch';
import { formatAmount, isWeightUnit } from '../../shared/gameplay/units';
import { isInstanceKey } from '../../shared/gameplay/itemInstances';
import { TOOL_KINDS, PART_SLOT_NAME, PARTS } from '../../shared/gameplay/toolParts';
import type { Sim } from '../../shared/sim';

export type ItemCat = 'tool' | 'material' | 'food' | 'block' | 'bag';

export const CAT_NAME: Record<ItemCat, string> = { tool: '도구와 무기', material: '재료', food: '음식과 물', block: '건축 블록', bag: '가방' };

/** 아이템이 속한 분류 */
export function itemCat(key: number): ItemCat {
  const d = ITEMS[baseOf(key)];
  if (!d) return 'material';
  if (d.kind === 'container') return 'bag';
  if (d.kind === 'tool' || d.weapon) return 'tool';
  if (d.food || d.fluidCap) return 'food';
  if (d.block !== undefined) return 'block';
  return 'material';
}

export const hexOf = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
export const fmtKg = (kg: number): string => (kg >= 10 ? Math.round(kg * 10) / 10 : Math.round(kg * 100) / 100).toString();

/** 이 아이템 묶음이 가방에서 차지하는 몸이 느끼는 무게(kg)가 아니라 실제 질량(kg) */
export const stackMass = (inv: Inventory, key: number, n: number): number => inv.keyMass(key) * n;

/** 마우스를 올렸을 때 보이는 설명 */
export function itemTooltip(sim: Sim, key: number, n = 1): string {
  const d = ITEMS[baseOf(key)];
  if (!d) return '';
  const lines: string[] = [d.name];
  const inst = isInstanceKey(key) ? sim.items.get(key) : undefined;
  lines.push(`무게 ${fmtKg(sim.items.massOf(key) || d.mass)}kg${n > 1 ? ` x ${formatAmount(key, n)}` : ''}${(d.hands ?? 1) === 2 && d.kind === 'tool' ? ' · 양손' : d.kind === 'tool' ? ' · 한손' : ''}`);
  if (inst && inst.maxDurability > 0) {
    lines.push(`내구도 ${Math.round(inst.durability)} / ${Math.round(inst.maxDurability)}`);
    lines.push(`피해 ${Math.round(inst.damage * 10) / 10} · 강도 ${Math.round(inst.strength * 10) / 10} · 경도 ${Math.round(inst.hardness * 10) / 10}`);
    if (inst.parts) lines.push(`부품: ${Object.entries(inst.parts).map(([slot, it]) => `${PART_SLOT_NAME[slot as keyof typeof PART_SLOT_NAME] ?? slot} ${ITEMS[it as number]?.name ?? ''}`).join(', ')}`);
  }
  if (inst?.fluid && inst.fluid.ml >= 1) lines.push(`${inst.fluid.kind === 'salt' ? '바닷물' : '맑은 물'} ${Math.round(inst.fluid.ml)}ml`);
  if (d.fluidCap) lines.push(`담을 수 있는 양 ${d.fluidCap}ml`);
  if (d.food) lines.push(`먹으면 허기 +${Math.round(d.food.nutrition * 100)}%${d.food.water ? ` · 수분 +${d.food.water}ml` : ''}`);
  if (d.carryBonus) lines.push(`메면 들 수 있는 무게 +${d.carryBonus}kg${d.reduction ? ` · 안의 짐 무게 -${Math.round(d.reduction * 100)}%` : ''}`);
  const part = PARTS[baseOf(key)];
  if (part) lines.push(`도구 부품: ${PART_SLOT_NAME[part.slot]}`);
  if (TOOL_KINDS[baseOf(key)] && !inst) lines.push('도구 만들기에서 부품을 조합해 만든다');
  if (isWeightUnit(key)) lines.push('무게 단위(g)로 센다');
  return lines.join('\n');
}
