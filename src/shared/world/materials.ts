/**
 * 재료 물성: 블록을 부수는 데 드는 일, 맞는 도구, 충격에 대한 약함, 부서지면 나오는 아이템.
 *
 * 시간 모델 (현실 ÷ CONFIG.work.timeScale):
 *   사람이 오래 낼 수 있는 일률은 약 75 W 이다. 흙 1 ㎥를 삽으로 파는 데 현실에서 1~2시간이 걸리고,
 *   이는 약 0.4 MJ 에 해당한다. 게임에서는 이것을 1/40 로 줄이고, 통나무 한 칸을 도끼로 20번(약 10초)에 맞춰 재료별로 조정했다.
 *   걸리는 시간(초) = 일(J) / (사람 일률 × 도구 효율 × 시간 배율)
 */
import { BLOCK_BASE, Block } from './blocks';
import { CONFIG } from '../core/config';
import { Item } from '../gameplay/items';

/** 'any' 는 맨손이든 도구든 상관없이 쉽게 부서지는 것 (잎, 천 등) */
export type ToolNeed = 'shovel' | 'axe' | 'pick' | 'any';
export type ToolClass = 'hand' | 'shovel' | 'axe' | 'pick' | 'rod' | 'blade' | 'gun';

export interface MaterialInfo {
  tool: ToolNeed;
  /** 맞는 도구로 한 칸을 완전히 부수는 데 필요한 일 (kJ) */
  work: number;
  /** 충격에 약한 정도 (클수록 쉽게 상한다) */
  brittle: number;
  /** 부서지면 나오는 [아이템, 개수] */
  yield?: [number, number];
  /** 가끔 덤으로 나오는 [아이템, 개수, 확률 0~1] (잎에서 열매 등) */
  bonus?: [number, number, number];
}

const M: Record<number, MaterialInfo> = {
  [Block.Grass]: { tool: 'shovel', work: 198, brittle: 0.5, yield: [Item.Dirt, 2] },
  [Block.Dirt]: { tool: 'shovel', work: 179, brittle: 0.6, yield: [Item.Dirt, 2] }, // 삽으로 약 1분
  [Block.Sand]: { tool: 'shovel', work: 132, brittle: 0.3, yield: [Item.Sand, 2] },
  [Block.Stone]: { tool: 'pick', work: 596, brittle: 0.8, yield: [Item.Stone, 2] }, // 곡괭이로 약 3분20초
  [Block.Planks]: { tool: 'axe', work: 20, brittle: 3, yield: [Item.Plank, 1] },
  [Block.Log]: { tool: 'axe', work: 30, brittle: 1.5, yield: [Item.Log, 1] }, // 도끼로 통나무 20번 휘두르면 부서진다 (약 10초)
  [Block.Leaves]: { tool: 'any', work: 4, brittle: 10, yield: [Item.Leaves, 1], bonus: [Item.Fruit, 1, 0.2] },
  [Block.Sail]: { tool: 'any', work: 4, brittle: 6, yield: [Item.Cloth, 1] },
  [Block.Helm]: { tool: 'axe', work: 22, brittle: 3, yield: [Item.Helm, 1] },
  [Block.Rudder]: { tool: 'axe', work: 20, brittle: 3, yield: [Item.Rudder, 1] },
  [Block.Vane]: { tool: 'any', work: 4, brittle: 6, yield: [Item.Vane, 1] },
  [Block.Keel]: { tool: 'axe', work: 40, brittle: 1.5, yield: [Item.Keel, 1] },
  [Block.Anchor]: { tool: 'pick', work: 80, brittle: 1, yield: [Item.Anchor, 1] },
  [Block.Oar]: { tool: 'axe', work: 15, brittle: 3, yield: [Item.Oar, 1] },
  [Block.Lamp]: { tool: 'any', work: 6, brittle: 6, yield: [Item.Lamp, 1] },
  [Block.Cannon]: { tool: 'pick', work: 110, brittle: 1, yield: [Item.Cannon, 1] },
  [Block.Stove]: { tool: 'pick', work: 70, brittle: 1, yield: [Item.Stove, 1] },
};

export const MATERIAL: (MaterialInfo | undefined)[] = [];
// 방향 변형 블록은 기준 블록과 같은 재질이다
for (let i = 0; i < 256; i++) MATERIAL[i] = M[BLOCK_BASE[i]];

/** 도구 종류별 효율: [필요 도구][사용한 도구] */
const EFF: Record<Exclude<ToolNeed, 'any'>, Record<ToolClass, number>> = {
  shovel: { shovel: 1, hand: 0.25, axe: 0.3, pick: 0.3, rod: 0.25, blade: 0.2, gun: 0.1 },
  axe: { axe: 1, hand: 0.12, shovel: 0.3, pick: 0.3, rod: 0.12, blade: 0.5, gun: 0.1 },
  pick: { pick: 1, hand: 0.02, axe: 0.25, shovel: 0.2, rod: 0.02, blade: 0.1, gun: 0.05 },
};

/** 한 칸을 맞는 도구 기준으로 부수는 일률 비율 */
export function toolEfficiency(need: ToolNeed, using: ToolClass, quality = 1): number {
  if (need === 'any') return 1;
  return EFF[need][using] * (using === need ? quality : 1);
}

/** 초당 피해 비율 (1 = 한 칸 완전 파괴) */
export function damagePerSecond(blockId: number, using: ToolClass, quality = 1): number {
  const m = MATERIAL[blockId];
  if (!m) return 0;
  const W = CONFIG.work;
  return (W.humanPower * toolEfficiency(m.tool, using, quality) * W.timeScale) / (m.work * 1000);
}

/**
 * 한 번 휘두르는 데 걸리는 시간(초). 한 번의 타격이 주는 피해 = 초당 피해 × 이 시간이라서,
 * 휘두르는 속도가 달라도 시간 배율에 따른 전체 작업 시간은 그대로다.
 */
export const SWING_TIME: Record<ToolClass, number> = { hand: 0.6, shovel: 0.65, axe: 0.5, pick: 0.7, rod: 0.6, blade: 0.45, gun: 0.35 };

/** 한 번 타격이 주는 피해 비율 (1 = 한 칸 완전 파괴) */
export function damagePerSwing(blockId: number, using: ToolClass, quality = 1): number {
  return damagePerSecond(blockId, using, quality) * SWING_TIME[using];
}

/** 걸리는 시간(초) 안내용 */
export function secondsToBreak(blockId: number, using: ToolClass, quality = 1): number {
  const r = damagePerSecond(blockId, using, quality);
  return r > 0 ? 1 / r : Infinity;
}

/** 충격 에너지(J)가 칸에 주는 피해 비율. 충격은 천천히 파는 것보다 훨씬 효과적으로 부순다 */
export function impactDamage(blockId: number, joules: number): number {
  const m = MATERIAL[blockId];
  if (!m) return 0;
  // 캐는 일(work)을 줄여도 충격에 견디는 정도는 그대로다 (통나무 work 68 → 30 으로 조정하기 전 기준)
  const toughness = (m.tool === 'shovel' ? m.work : m.work * 2) * (68 / 30);
  return (joules * CONFIG.work.impactEfficiency * m.brittle) / (toughness * 1000);
}
