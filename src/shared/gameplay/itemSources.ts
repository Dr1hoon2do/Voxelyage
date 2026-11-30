/**
 * 아이템 정보 자동 설명: 어디서 얻는지(제작, 채집, 상점, 전리품, 사냥, 낚시)와 어디에 쓰이는지.
 * 레시피, 블록 재질, 상점 목록, 전리품 규칙에서 계산하므로 아이템을 더해도 문장을 따로 적지 않는다.
 * 바이옴 특산은 블록마다 어느 바다에서 나오는지만 아래 표로 알려 준다.
 */
import { BLOCK_INFO, Block } from '../world/blocks';
import { MATERIAL } from '../world/materials';
import { SEA_BIOMES, type SeaBiomeId } from '../world/seaBiomes';
import { NPC_KINDS } from '../npc/kinds';
import { shipLoot } from '../systems/seaFleet';
import { baseOf } from './batch';
import { Item } from './content/itemIds';
import { RECIPES } from './recipes';
import { ITEMS } from './itemRegistry';
import { PARTS, PART_SLOT_NAME, TOOL_KINDS } from './toolParts';
import './content/recipes';
import './content/parts';
import './content/npcKinds';

/** 블록 → 그 블록이 나오는 바다 바이옴 */
const BLOCK_BIOME: Partial<Record<number, SeaBiomeId>> = {
  [Block.Coral]: 'tropic',
  [Block.SpiceBush]: 'tropic',
  [Block.CopperOre]: 'north',
  [Block.Sulfur]: 'volcano',
  [Block.IronOre]: 'volcano',
  [Block.Obsidian]: 'volcano',
  [Block.Basalt]: 'volcano',
  [Block.TreasureChest]: 'reef',
};

/** 블록이 아닌 곳에서 얻는 것 (사냥, 낚시, 북쪽의 모피) */
const OTHER_SOURCES: Record<number, string[]> = {
  [Item.RawFish]: ['낚시 (낚싯대로 물고기를 건진다)'],
  [Item.RawMeat]: ['사냥 (멧돼지, 닭, 소)'],
  [Item.Hide]: ['사냥 (칼이 있어야 얻는다)'],
  [Item.Bone]: ['사냥 (칼이 있어야 얻는다)'],
  [Item.Fur]: [`사냥 (${SEA_BIOMES.north.name}의 짐승, 칼이 있어야 얻는다)`],
  [Item.PirateMark]: ['적대 해적선 전리품 (해군 장교에게 팔면 금화를 준다)'],
  [Item.Coin]: ['거래, 의뢰, 전리품'],
};

let gather: Map<number, string[]> | null = null;
let shops: Map<number, string[]> | null = null;
let loot: Map<number, string[]> | null = null;

function gatherMap(): Map<number, string[]> {
  if (gather) return gather;
  gather = new Map();
  const add = (item: number | undefined, text: string) => {
    if (item === undefined) return;
    const a = gather!.get(item) ?? [];
    if (!a.includes(text)) a.push(text);
    gather!.set(item, a);
  };
  const seenName = new Set<string>();
  for (let id = 1; id < 256; id++) {
    const m = MATERIAL[id];
    const info = BLOCK_INFO[id];
    if (!m || !info || id !== (m ? id : 0)) continue;
    const key = `${info.name}`;
    const biome = BLOCK_BIOME[id];
    const where = biome ? ` (${SEA_BIOMES[biome].name})` : '';
    if (seenName.has(key)) continue;
    seenName.add(key);
    add(m.yield?.[0], `채집: ${info.name}${where}`);
    add(m.bonus?.[0], `채집: ${info.name}에서 가끔${where}`);
    add(m.bonus2?.[0], `채집: ${info.name}에서 가끔${where}`);
    for (const s of m.stepDrops ?? []) add(s.item, `채집: ${info.name}을(를) 캐는 동안${where}`);
  }
  return gather;
}

function shopMap(): Map<number, string[]> {
  if (shops) return shops;
  shops = new Map();
  for (const k of Object.values(NPC_KINDS)) for (const w of k.merchant?.wares ?? []) shops.set(w.item, [...(shops.get(w.item) ?? []), `상점: ${k.title}`]);
  return shops;
}

function lootMap(): Map<number, string[]> {
  if (loot) return loot;
  loot = new Map();
  for (const size of ['small', 'medium', 'large'] as const)
    for (let n = 0; n < 40; n++)
      for (const [item] of shipLoot(size, 'pirate', n, 1).items) {
        const text = `전리품: ${size === 'small' ? '소형' : size === 'medium' ? '중형' : '대형'} 해적선`;
        const a = loot.get(item) ?? [];
        if (!a.includes(text)) a.push(text);
        loot.set(item, a);
      }
  return loot;
}

/** 이 아이템을 얻는 방법들 */
export function itemSources(key: number): string[] {
  const id = baseOf(key);
  const out: string[] = [];
  // 제작: 같은 물건을 재료만 바꿔 만드는 묶음은 한 줄로
  const seen = new Set<string>();
  for (const r of RECIPES) {
    if (r.output[0] !== id) continue;
    const name = r.group ? r.group.name : r.name;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(`제작: ${name}${r.station === 'stove' ? ' (화덕 근처)' : r.station === 'forge' ? ' (대장간 근처)' : ''}`);
  }
  if (TOOL_KINDS[id]) out.push('제작: 도구 만들기에서 머리, 손잡이, 로프를 조립');
  out.push(...(gatherMap().get(id) ?? []));
  out.push(...(OTHER_SOURCES[id] ?? []));
  out.push(...(shopMap().get(id) ?? []));
  out.push(...(lootMap().get(id) ?? []));
  return out;
}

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
