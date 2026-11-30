/**
 * 아이템 쓰임 자동 설명: 어떤 레시피의 재료인지, 도구 부품인지, 탄약인지.
 * 얻는 방법(채집, 상점, 전리품)은 적지 않는다: 처음 얻는 길은 나중에 도전과제 같은 시스템으로 따로 안내한다.
 */
import { baseOf } from './batch';
import { RECIPES } from './recipes';
import { ITEMS } from './itemRegistry';
import { PARTS, PART_SLOT_NAME } from './toolParts';
import './content/recipes';
import './content/parts';

/** 이 아이템이 쓰이는 곳들 */
export function itemUses(key: number): string[] {
  const id = baseOf(key);
  const out: string[] = [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const r of RECIPES) {
    if (!r.inputs.some(([i]) => i === id)) continue;
    const n = r.group ? r.group.name : r.name;
    if (seen.has(n)) continue;
    seen.add(n);
    names.push(n);
  }
  if (names.length) out.push(`재료: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` 외 ${names.length - 4}가지` : ''}`);
  const part = PARTS[id];
  if (part) out.push(`도구 부품: ${PART_SLOT_NAME[part.slot]}`);
  const guns = Object.values(ITEMS).filter((d) => d?.weapon?.ammo === id).map((d) => d.name);
  if (guns.length) out.push(`탄약: ${guns.join(', ')}`);
  if (ITEMS[id]?.food) out.push('먹을 수 있다');
  return out;
}
