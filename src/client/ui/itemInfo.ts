/** 아이템 표시용 도우미: 설명(마우스를 올리면 뜨는 글), 무게 글, 색 */
import { ITEMS } from '../../shared/gameplay/items';
import { baseOf } from '../../shared/gameplay/batch';
import { formatAmount } from '../../shared/gameplay/units';
import { isInstanceKey } from '../../shared/gameplay/itemInstances';
import { PART_SLOT_NAME } from '../../shared/gameplay/toolParts';
import type { Sim } from '../../shared/sim';

export const hexOf = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
export const fmtKg = (kg: number): string => (kg >= 10 ? Math.round(kg * 10) / 10 : Math.round(kg * 100) / 100).toString();
/** 아주 가벼운 것도 0 으로 보이지 않게 */
export const fmtWeight = (kg: number): string => (kg > 0 && kg < 0.01 ? '<0.01' : fmtKg(kg));

/** 한 개의 질량 (개별 아이템은 담긴 물까지) */
const unitMass = (sim: Sim, key: number): number => sim.items.massOf(key) || ITEMS[baseOf(key)]?.mass || 0;

/** 칸 오른쪽 위에 보이는 총 무게 글 (개수 x 개당 무게) */
export const cellWeight = (sim: Sim, key: number, n: number): string => `${fmtWeight(unitMass(sim, key) * n)}kg`;

/**
 * 마우스를 올렸을 때 보이는 설명 (마인크래프트처럼 간단하게).
 *  첫 줄 이름, 개수 또는 내구도, 총 무게(개당 무게), 그리고 도구 성능이나 먹었을 때 효과 같은 아이템 효과.
 *  블록과 재료는 효과가 없으니 앞의 세 줄이 전부다. 가격과 얻는 곳은 적지 않고, 쓰임은 사전에서 본다.
 */
export function itemTip(sim: Sim, key: number, n = 1): string {
  const d = ITEMS[baseOf(key)];
  if (!d) return '';
  const lines: string[] = [d.name];
  const inst = isInstanceKey(key) ? sim.items.get(key) : undefined;
  const per = unitMass(sim, key);
  const hasDur = !!inst && inst.maxDurability > 0;
  if (hasDur) lines.push(`내구도 ${Math.round(inst.durability)} / ${Math.round(inst.maxDurability)}`);
  else lines.push(`개수 ${formatAmount(key, n)}`);
  lines.push(n > 1 ? `무게 ${fmtWeight(per * n)}kg (개당 ${fmtWeight(per)}kg)` : `무게 ${fmtWeight(per)}kg`);
  // 효과
  if (hasDur) {
    lines.push(`피해 ${Math.round(inst.damage * 10) / 10} · 강도 ${Math.round(inst.strength * 10) / 10} · 경도 ${Math.round(inst.hardness * 10) / 10}`);
    if (inst.parts) lines.push(`부품: ${Object.entries(inst.parts).map(([slot, it]) => `${PART_SLOT_NAME[slot as keyof typeof PART_SLOT_NAME] ?? slot} ${ITEMS[it as number]?.name ?? ''}`).join(', ')}`);
  }
  const w = d.weapon;
  if (w) lines.push(`${w.kind === 'ranged' ? '원거리' : '근접'} 피해 ${w.damage} · ${w.kind === 'ranged' ? '사거리' : '닿는 거리'} ${w.reach}m · 간격 ${w.cooldown}초${w.ammo !== undefined ? ` · 탄약 ${ITEMS[w.ammo]?.name}` : ''}`);
  if (inst?.fluid && inst.fluid.ml >= 1) lines.push(`${inst.fluid.kind === 'salt' ? '바닷물' : '맑은 물'} ${Math.round(inst.fluid.ml)}ml`);
  if (d.fluidCap) lines.push(`담을 수 있는 양 ${d.fluidCap}ml`);
  if (d.food) lines.push(`${d.food.nutrition < 0 ? '먹으면 탈이 난다 · 허기 ' : '먹으면 허기 +'}${Math.round(d.food.nutrition * 100)}%${d.food.water ? ` · 수분 +${d.food.water}ml` : ''}`);
  if (d.capacity) lines.push(`담을 수 있는 무게 ${d.capacity}kg`);
  if (d.carryBonus) lines.push(`메면 들 수 있는 무게 +${d.carryBonus}kg${d.reduction ? ` · 안의 짐 무게 -${Math.round(d.reduction * 100)}%` : ''}`);
  else if (d.reduction) lines.push(`안의 짐 무게 -${Math.round(d.reduction * 100)}%`);
  if (d.preserve) lines.push(`안의 음식이 ${d.preserve}배 느리게 상한다`);
  if (d.shelfLife) lines.push(`유통기한 ${d.shelfLife}일`);
  return lines.join('\n');
}
