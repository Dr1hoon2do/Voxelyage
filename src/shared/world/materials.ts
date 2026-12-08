/**
 * 재료 물성: 블록의 체력·경도·강도, 분류, 부서지면 나오는 아이템, 충격에 대한 약함.
 *
 *   hp        체력. 누적 피해는 0~1 비율로 저장하고, 이 값으로 나눈 비율이다
 *   hardness  경도. 이 값 이하의 피해는 0 (고정 감소)
 *   strength  강도. 피해 × 10 / (10 + 강도) (비율 감소). 구조물은 -5 가 더해진다 (damage.ts)
 *   tag       분류. 도구는 맞는 분류에 배율을 받는다 (도끼 → 목재)
 *
 * 피해 한 번 = 도구 머리 피해 × 분류 배율 → 강도 → 경도 → 체력 순서로 깎인다 (damage.ts).
 * 도구 머리 피해는 아직 도구 종류별 임시 값이다 (개별 도구와 부품은 다음 단계에서 대체한다).
 */
import { BLOCK_BASE, Block } from './blocks';
import { BLOCK_PARTS, WOODS, cartBlockId, cartItemId } from './woods';
import { CONFIG } from '../core/config';
import { Item } from '../gameplay/items';
import { reduceDamage } from './damage';

export type BlockTag = 'wood' | 'stone' | 'soil' | 'plant' | 'cloth' | 'misc';
export type ToolClass = 'hand' | 'shovel' | 'axe' | 'pick' | 'rod' | 'blade' | 'gun';

/** 누적 피해가 step(0~1)만큼 쌓일 때마다 나오는 아이템 (송진, 속껍질, 자갈의 부싯돌 …) */
export interface StepDrop {
  step: number;
  item: number;
  n: number;
  /** 자연 생성 블록에서만 나온다 (플레이어가 놓은 블록과 배의 블록은 안 나온다) */
  natural?: boolean;
}

export interface MaterialInfo {
  tag: BlockTag;
  hp: number;
  hardness: number;
  strength: number;
  /** 충격에 약한 정도 (클수록 쉽게 상한다). 두 칸이 부딪힐 때 약한 쪽이 에너지를 더 받는다 */
  brittle: number;
  /** 충격 에너지(kJ)를 피해로 바꿀 때의 기준 단단함. 값이 클수록 충돌에 덜 다친다 */
  toughness: number;
  /** 부서지면 나오는 [아이템, 개수] */
  yield?: [number, number];
  /** 가끔 덤으로 나오는 [아이템, 개수, 확률 0~1] (잎에서 열매 등) */
  bonus?: [number, number, number];
  /** 두 번째 덤 드롭 [아이템, 개수, 확률] */
  bonus2?: [number, number, number];
  /** 세 번째 덤 드롭 [아이템, 개수, 확률] (잎에서 묘목) */
  bonus3?: [number, number, number];
  /** 누적 피해 단계마다 나오는 아이템 (블록은 부서질 때까지 남는다) */
  stepDrops?: StepDrop[];
}

/** 이전 방식(작업량 kJ)의 충격 기준 단단함. 충돌 피해가 이전과 같은 정도가 되게 맞춘 값 */
const legacy = (work: number, shovel = false): number => (shovel ? work : work * 2) * (68 / 30);

const M: Record<number, MaterialInfo> = {
  [Block.Grass]: { tag: 'soil', hp: 150, hardness: 0, strength: 0, brittle: 0.5, toughness: legacy(198, true), yield: [Item.Dirt, 2] },
  [Block.Dirt]: { tag: 'soil', hp: 150, hardness: 0, strength: 0, brittle: 0.6, toughness: legacy(179, true), yield: [Item.Dirt, 2] },
  [Block.Sand]: { tag: 'soil', hp: 100, hardness: 0, strength: 0, brittle: 0.3, toughness: legacy(132, true), yield: [Item.Sand, 2] },
  [Block.Stone]: { tag: 'stone', hp: 400, hardness: 20, strength: 2, brittle: 0.8, toughness: legacy(596), yield: [Item.Stone, 2] },
  [Block.Planks]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 3, toughness: legacy(20), yield: [Item.Plank, 1] },
  [Block.Log]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 1.5, toughness: legacy(30), yield: [Item.Log, 1] },
  [Block.Leaves]: { tag: 'plant', hp: 4, hardness: 0, strength: 0, brittle: 10, toughness: legacy(4), yield: [Item.Leaves, 1], bonus: [Item.Coconut, 1, 0.04], bonus2: [Item.Branch, 1, 0.1], bonus3: [Item.PalmSapling, 1, 0.08] },
  [Block.Sail]: { tag: 'cloth', hp: 6, hardness: 0, strength: 0, brittle: 6, toughness: legacy(4), yield: [Item.Cloth, 1] },
  [Block.Helm]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 3, toughness: legacy(22), yield: [Item.Helm, 1] },
  [Block.Rudder]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 3, toughness: legacy(20), yield: [Item.Rudder, 1] },
  [Block.Vane]: { tag: 'cloth', hp: 6, hardness: 0, strength: 0, brittle: 6, toughness: legacy(4), yield: [Item.Vane, 1] },
  [Block.Keel]: { tag: 'wood', hp: 150, hardness: 10, strength: 0, brittle: 1.5, toughness: legacy(40), yield: [Item.Keel, 1] },
  [Block.Anchor]: { tag: 'stone', hp: 300, hardness: 10, strength: 2, brittle: 1, toughness: legacy(80), yield: [Item.Anchor, 1] },
  [Block.Oar]: { tag: 'wood', hp: 75, hardness: 5, strength: 0, brittle: 3, toughness: legacy(15), yield: [Item.Oar, 1] },
  [Block.Lamp]: { tag: 'misc', hp: 8, hardness: 0, strength: 0, brittle: 6, toughness: legacy(6), yield: [Item.Lamp, 1] },
  [Block.Cannon]: { tag: 'stone', hp: 300, hardness: 15, strength: 2, brittle: 1, toughness: legacy(110), yield: [Item.Cannon, 1] },
  [Block.WaterBarrel]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 2, toughness: legacy(30), yield: [Item.WaterBarrel, 1] },
  [Block.RainCatcher]: { tag: 'wood', hp: 60, hardness: 5, strength: 0, brittle: 2, toughness: legacy(20), yield: [Item.RainCatcher, 1] },
  [Block.Distiller]: { tag: 'stone', hp: 200, hardness: 10, strength: 0, brittle: 1, toughness: legacy(70), yield: [Item.Distiller, 1] },
  [Block.CartBox]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 2, toughness: legacy(30), yield: [Item.CartBox, 1] },
  [Block.CartWheel]: { tag: 'wood', hp: 80, hardness: 8, strength: 0, brittle: 2, toughness: legacy(25), yield: [Item.CartWheel, 1] },
  [Block.Ramp]: { tag: 'wood', hp: 80, hardness: 8, strength: 0, brittle: 2, toughness: legacy(25), yield: [Item.CartBox, 1] },
  [Block.CartHandle]: { tag: 'wood', hp: 40, hardness: 5, strength: 0, brittle: 2, toughness: legacy(15), yield: [Item.CartHandle, 1] },
  [Block.Stove]: { tag: 'stone', hp: 200, hardness: 10, strength: 0, brittle: 1, toughness: legacy(70), yield: [Item.Stove, 1] },
  // 자갈: 블록은 드랍하지 않고, 누적 피해 25%마다 부싯돌이 1개씩 (총 4개)
  [Block.Gravel]: { tag: 'soil', hp: 100, hardness: 0, strength: 0, brittle: 0.4, toughness: legacy(150, true), stepDrops: [{ step: 0.25, item: Item.Flint, n: 1 }] },
  // 바닥의 부싯돌: 체력 1이라 맨손으로 바로 줍는다
  [Block.FlintStone]: { tag: 'misc', hp: 1, hardness: 0, strength: 0, brittle: 10, toughness: legacy(1), yield: [Item.Flint, 1] },
  [Block.Pyrite]: { tag: 'stone', hp: 100, hardness: 10, strength: 0, brittle: 0.8, toughness: legacy(200), yield: [Item.Pyrite, 1] },
  // 바다 바이옴 특산 (광석은 곡괭이, 황과 산호는 곡괭이, 덤불은 맨손)
  [Block.CopperOre]: { tag: 'stone', hp: 300, hardness: 12, strength: 1, brittle: 0.8, toughness: legacy(300), yield: [Item.CopperOre, 1] },
  [Block.IronOre]: { tag: 'stone', hp: 400, hardness: 16, strength: 2, brittle: 0.8, toughness: legacy(400), yield: [Item.IronOre, 1] },
  [Block.Sulfur]: { tag: 'stone', hp: 120, hardness: 4, strength: 0, brittle: 1, toughness: legacy(120), yield: [Item.Sulfur, 2] },
  [Block.Obsidian]: { tag: 'stone', hp: 500, hardness: 20, strength: 2, brittle: 2, toughness: legacy(500), yield: [Item.Obsidian, 1] },
  [Block.Basalt]: { tag: 'stone', hp: 450, hardness: 20, strength: 2, brittle: 0.8, toughness: legacy(620), yield: [Item.Stone, 2] },
  [Block.Coral]: { tag: 'stone', hp: 60, hardness: 4, strength: 0, brittle: 2, toughness: legacy(60), yield: [Item.Coral, 1], bonus: [Item.Pearl, 1, 0.2] },
  [Block.SpiceBush]: { tag: 'plant', hp: 4, hardness: 0, strength: 0, brittle: 10, toughness: legacy(4), yield: [Item.Spice, 2] },
  [Block.Forge]: { tag: 'stone', hp: 200, hardness: 10, strength: 0, brittle: 1, toughness: legacy(70), yield: [Item.Forge, 1] },
  // 난파선 보물 상자: 부수면 금화와 덤이 쏟아진다
  [Block.TreasureChest]: { tag: 'wood', hp: 60, hardness: 5, strength: 0, brittle: 2, toughness: legacy(20), yield: [Item.Coin, 80], bonus: [Item.IronIngot, 2, 0.5], bonus2: [Item.TreasureMap, 1, 0.5] },
  // 던전 핵: 부술 수 없다 (사실상)
  [Block.DungeonCore]: { tag: 'stone', hp: 1e9, hardness: 99, strength: 99, brittle: 0, toughness: legacy(1e9), yield: [Item.Stone, 1] },
  [Block.TallGrass]: { tag: 'plant', hp: 2, hardness: 0, strength: 0, brittle: 10, toughness: legacy(2), yield: [Item.GrassStalk, 1] },
  [Block.PalmSapling]: { tag: 'plant', hp: 2, hardness: 0, strength: 0, brittle: 10, toughness: legacy(2), yield: [Item.PalmSapling, 1] },
  [Block.PineSapling]: { tag: 'plant', hp: 2, hardness: 0, strength: 0, brittle: 10, toughness: legacy(2), yield: [Item.PineSapling, 1] },
  [Block.OakSapling]: { tag: 'plant', hp: 2, hardness: 0, strength: 0, brittle: 10, toughness: legacy(2), yield: [Item.OakSapling, 1] },
  [Block.Nettle]: { tag: 'plant', hp: 2, hardness: 0, strength: 0, brittle: 10, toughness: legacy(2), yield: [Item.Nettle, 1] },
  // 목재 종류 (체력, 경도, 강도): 소나무 120/12/0, 참나무 200/20/2, 대나무 100/10/0. 야자수(기존)는 100/10/0
  [Block.PineLog]: { tag: 'wood', hp: 120, hardness: 12, strength: 0, brittle: 1.5, toughness: legacy(30), yield: [Item.PineLog, 1], stepDrops: [{ step: 0.2, item: Item.Resin, n: 10, natural: true }] },
  [Block.PinePlanks]: { tag: 'wood', hp: 120, hardness: 12, strength: 0, brittle: 3, toughness: legacy(20), yield: [Item.PinePlank, 1] },
  [Block.OakLog]: { tag: 'wood', hp: 200, hardness: 20, strength: 2, brittle: 1.5, toughness: legacy(30), yield: [Item.OakLog, 1] },
  [Block.OakPlanks]: { tag: 'wood', hp: 200, hardness: 20, strength: 2, brittle: 3, toughness: legacy(20), yield: [Item.OakPlank, 1] },
  [Block.Bamboo]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 1.5, toughness: legacy(30), yield: [Item.Bamboo, 1] },
  [Block.BambooPlanks]: { tag: 'wood', hp: 100, hardness: 10, strength: 0, brittle: 3, toughness: legacy(20), yield: [Item.BambooPlank, 1] },
  [Block.PineLeaves]: { tag: 'plant', hp: 4, hardness: 0, strength: 0, brittle: 10, toughness: legacy(4), yield: [Item.PineLeaf, 1], bonus: [Item.Fruit, 1, 0.04], bonus2: [Item.Branch, 1, 0.1], bonus3: [Item.PineSapling, 1, 0.08] },
  [Block.OakLeaves]: { tag: 'plant', hp: 4, hardness: 0, strength: 0, brittle: 10, toughness: legacy(4), yield: [Item.OakLeaf, 1], bonus: [Item.Fruit, 1, 0.04], bonus2: [Item.Branch, 1, 0.1], bonus3: [Item.OakSapling, 1, 0.08] },
};

export const MATERIAL: (MaterialInfo | undefined)[] = [];
// 방향 변형 블록은 기준 블록과 같은 재질이다
for (let i = 0; i < 256; i++) MATERIAL[i] = M[BLOCK_BASE[i]];
// 수레 블록은 나무 종류마다 튼튼함과 드랍 아이템이 다르다 (woods.ts)
WOODS.forEach((wd, w) => {
  BLOCK_PARTS.forEach((part, i) => {
    const id = cartBlockId(w, i);
    const base = M[BLOCK_BASE[id]]!;
    MATERIAL[id] = { ...base, hp: Math.round(base.hp * wd.sturdy), toughness: base.toughness * wd.sturdy, yield: [cartItemId(w, part.item), 1] };
  });
});

/**
 * 도구 종류별 머리 피해와 분류 배율 (임시: 개별 도구가 생기면 부품에서 계산한다).
 *   곡괭이는 돌에만 4배(시작 도구로 돌을 캘 수 있게 임시로 높게 잡았다). 나무는 맨손처럼 못 벤다.
 */
const TOOL: Record<ToolClass, { damage: number; tags: BlockTag[]; mult: number }> = {
  hand: { damage: 1, tags: [], mult: 1 },
  shovel: { damage: 8, tags: ['soil'], mult: 2 },
  axe: { damage: 8, tags: ['wood'], mult: 2 },
  pick: { damage: 8, tags: ['stone'], mult: 4 },
  rod: { damage: 1, tags: [], mult: 1 },
  blade: { damage: 5, tags: ['plant', 'cloth'], mult: 2 },
  gun: { damage: 1, tags: [], mult: 1 },
};

/** 한 번 맞힐 때 도구가 주는 원래 피해 (강도·경도를 적용하기 전) */
export function toolDamage(cls: ToolClass, tag: BlockTag, quality = 1, headDamage?: number): number {
  const t = TOOL[cls];
  return (headDamage ?? t.damage) * quality * (t.tags.includes(tag) ? t.mult : 1);
}

/**
 * 한 번 휘두르는 데 걸리는 시간(초). 한 번의 타격이 주는 피해는 휘두르는 시간과 상관없고,
 * 걸리는 시간 = 타격 횟수 × 이 시간이다.
 */
export const SWING_TIME: Record<ToolClass, number> = { hand: 0.6, shovel: 0.65, axe: 0.5, pick: 0.7, rod: 0.6, blade: 0.45, gun: 0.35 };

/** 원래 피해(체력 단위)를 이 블록이 받는 비율(0~1 누적 피해에 더할 값)로 바꾼다. structure: 구조물(선박·잔해)의 블록인가 */
export function blockDamageFraction(blockId: number, raw: number, structure = false): number {
  const m = MATERIAL[blockId];
  if (!m) return 0;
  return reduceDamage(raw, m.strength, m.hardness, structure) / m.hp;
}

/** 한 번 타격이 주는 피해 비율 (1 = 한 칸 완전 파괴). 0 이면 이 도구로는 상처도 못 낸다 */
export function damagePerSwing(blockId: number, using: ToolClass, quality = 1, structure = false, headDamage?: number): number {
  const m = MATERIAL[blockId];
  if (!m) return 0;
  return blockDamageFraction(blockId, toolDamage(using, m.tag, quality, headDamage), structure);
}

/** 부수는 데 필요한 타격 횟수 (못 부수면 Infinity) */
export function swingsToBreak(blockId: number, using: ToolClass, quality = 1, structure = false, headDamage?: number): number {
  const per = damagePerSwing(blockId, using, quality, structure, headDamage);
  return per > 0 ? Math.ceil(1 / per - 1e-9) : Infinity;
}

/** 초당 피해 비율 (한 번 타격 / 휘두르는 시간) */
export function damagePerSecond(blockId: number, using: ToolClass, quality = 1, structure = false): number {
  return damagePerSwing(blockId, using, quality, structure) / SWING_TIME[using];
}

/** 걸리는 시간(초) 안내용 */
export function secondsToBreak(blockId: number, using: ToolClass, quality = 1, structure = false): number {
  return swingsToBreak(blockId, using, quality, structure) * SWING_TIME[using];
}

/** 충격 에너지(J)가 칸에 주는 피해 비율. 이전과 같은 기준의 원래 피해에 강도·경도를 적용한다 */
export function impactDamage(blockId: number, joules: number, structure = false): number {
  const m = MATERIAL[blockId];
  if (!m) return 0;
  const raw = ((joules * CONFIG.work.impactEfficiency * m.brittle) / (m.toughness * 1000)) * m.hp;
  return blockDamageFraction(blockId, raw, structure);
}
