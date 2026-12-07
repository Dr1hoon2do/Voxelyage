/**
 * 육지 몬스터와 보스의 정의 (데이터). 새 몬스터는 MONSTERS 에 한 줄을 더하고, 바이옴(biomes)에 이름을 올리면 나온다.
 * 난이도는 바이옴에 따라 정해진다: 같은 몬스터라도 어느 바이옴에 나오느냐가 곧 난이도다 (world/landBiomes.ts).
 */
import { Item } from '../gameplay/content/itemIds';
import type { LandBiomeId } from '../world/landBiomes';

/** 몸 모양: 모델과 움직임이 달라진다 */
export type MonsterShape = 'blob' | 'quad' | 'biped' | 'spider' | 'giant';

/** 보스가 쓰는 기술 */
export type BossMove = 'slam' | 'summon' | 'charge' | 'shoot';

/** [아이템, 최소, 최대, 확률] */
export type DropRule = [number, number, number, number];

export interface MonsterDef {
  id: string;
  name: string;
  shape: MonsterShape;
  hp: number;
  /** 한 번 물 때의 피해 */
  damage: number;
  /** 닿는 거리 (m)와 공격 간격 (초) */
  reach: number;
  cooldown: number;
  /** 달리는 속력 (m/s)과 알아채는 거리 (m) */
  speed: number;
  sight: number;
  /** 몸 크기: 지름과 키 (m). 모델은 이 크기에 맞춘다 */
  width: number;
  height: number;
  /** 몸 색과 포인트 색 */
  color: number;
  accent: number;
  /** 나오는 바이옴 (보스는 비워 둔다) */
  biomes: LandBiomeId[];
  /** 뽑힐 비중 */
  weight: number;
  drops: DropRule[];
  /** 보스: 기술과 전용 드랍(꼭 나온다), 다시 나오기까지의 게임 일수 */
  boss?: { moves: BossMove[]; loot: DropRule[]; respawnDays: number };
}

const common: DropRule[] = [[Item.Coin, 1, 4, 0.7]];

export const MONSTERS: Record<string, MonsterDef> = {};

function def(d: MonsterDef): void {
  MONSTERS[d.id] = d;
}

/* ---------- 일반 몬스터 ---------- */
def({ id: 'slime', name: '슬라임', shape: 'blob', hp: 24, damage: 5, reach: 1.3, cooldown: 1.4, speed: 2.6, sight: 14, width: 0.9, height: 0.8, color: 0x58c878, accent: 0xc8ffd8, biomes: ['start', 'tropic'], weight: 3, drops: [[Item.SlimeGel, 1, 2, 0.9], ...common] });
def({ id: 'goblin', name: '도깨비', shape: 'biped', hp: 36, damage: 8, reach: 1.6, cooldown: 1.1, speed: 3.6, sight: 18, width: 0.6, height: 1.3, color: 0x6a9a3a, accent: 0x7a5a2a, biomes: ['start', 'tropic', 'north'], weight: 3, drops: [[Item.GoblinTooth, 1, 2, 0.8], [Item.Coin, 2, 7, 0.8], [Item.Arrow, 1, 4, 0.2]] });
def({ id: 'spider', name: '독거미', shape: 'spider', hp: 44, damage: 10, reach: 1.5, cooldown: 0.9, speed: 4.8, sight: 20, width: 1.1, height: 0.7, color: 0x3a2a44, accent: 0xd03a3a, biomes: ['tropic', 'volcano'], weight: 3, drops: [[Item.SpiderFang, 1, 2, 0.8], [Item.GrassStalk, 1, 3, 0.5], ...common] });
def({ id: 'wolf', name: '늑대', shape: 'quad', hp: 55, damage: 11, reach: 1.6, cooldown: 0.9, speed: 6.2, sight: 24, width: 0.8, height: 0.95, color: 0x8a8f98, accent: 0x2c2f36, biomes: ['north'], weight: 4, drops: [[Item.WolfFang, 1, 2, 0.8], [Item.Fur, 1, 2, 0.8], [Item.RawMeat, 1, 2, 0.8]] });
def({ id: 'skeleton', name: '해골 전사', shape: 'biped', hp: 60, damage: 12, reach: 1.8, cooldown: 1.0, speed: 3.9, sight: 22, width: 0.6, height: 1.8, color: 0xe4e0d0, accent: 0x55505a, biomes: ['north', 'reef'], weight: 3, drops: [[Item.Bone, 1, 3, 0.9], [Item.Arrow, 2, 6, 0.5], [Item.Coin, 2, 8, 0.7]] });
def({ id: 'magmaling', name: '용암 슬라임', shape: 'blob', hp: 80, damage: 14, reach: 1.4, cooldown: 1.2, speed: 3.0, sight: 16, width: 1.1, height: 1.0, color: 0xd84a1a, accent: 0xffd070, biomes: ['volcano'], weight: 4, drops: [[Item.MagmaShard, 1, 2, 0.8], [Item.Sulfur, 1, 2, 0.4], ...common] });
def({ id: 'golem', name: '돌 골렘', shape: 'giant', hp: 220, damage: 22, reach: 2.2, cooldown: 1.8, speed: 2.4, sight: 18, width: 1.3, height: 2.6, color: 0x7a7a80, accent: 0xe8a030, biomes: ['volcano', 'reef'], weight: 2, drops: [[Item.Stone, 2, 5, 1], [Item.IronOre, 1, 3, 0.6], [Item.Coin, 5, 15, 0.8]] });
def({ id: 'wraith', name: '망령', shape: 'biped', hp: 90, damage: 16, reach: 1.8, cooldown: 1.0, speed: 4.4, sight: 26, width: 0.7, height: 1.9, color: 0x8890d8, accent: 0xe8ecff, biomes: ['reef'], weight: 4, drops: [[Item.SoulDust, 1, 3, 0.8], [Item.Coin, 4, 12, 0.8]] });

/* ---------- 바이옴 보스: 바이옴마다 하나, 전용 재료가 꼭 나온다 ---------- */
def({ id: 'slime_king', name: '슬라임 왕', shape: 'blob', hp: 340, damage: 14, reach: 2.4, cooldown: 1.6, speed: 3.2, sight: 30, width: 2.6, height: 2.2, color: 0x3fb86a, accent: 0xf2c230, biomes: [], weight: 0, drops: [[Item.SlimeGel, 4, 8, 1], [Item.Coin, 40, 80, 1]], boss: { moves: ['slam', 'summon'], loot: [[Item.RoyalGel, 2, 3, 1]], respawnDays: 3 } });
def({ id: 'spider_queen', name: '거미 여왕', shape: 'spider', hp: 560, damage: 18, reach: 2.6, cooldown: 1.0, speed: 5.4, sight: 34, width: 2.4, height: 1.5, color: 0x2c1f38, accent: 0xb04ae0, biomes: [], weight: 0, drops: [[Item.SpiderFang, 4, 8, 1], [Item.Coin, 60, 110, 1]], boss: { moves: ['charge', 'summon'], loot: [[Item.QueenFang, 2, 3, 1]], respawnDays: 3 } });
def({ id: 'frost_wolf', name: '서리 늑대왕', shape: 'quad', hp: 760, damage: 22, reach: 2.8, cooldown: 0.9, speed: 6.8, sight: 36, width: 1.7, height: 1.9, color: 0xc8dcea, accent: 0x6ab0e0, biomes: [], weight: 0, drops: [[Item.WolfFang, 4, 8, 1], [Item.Fur, 3, 6, 1], [Item.Coin, 80, 140, 1]], boss: { moves: ['charge', 'slam'], loot: [[Item.FrostFang, 2, 3, 1]], respawnDays: 3 } });
def({ id: 'lava_golem', name: '용암 골렘', shape: 'giant', hp: 1100, damage: 30, reach: 3.4, cooldown: 1.8, speed: 3.0, sight: 34, width: 3.0, height: 5.0, color: 0x4a3a3a, accent: 0xff7a1a, biomes: [], weight: 0, drops: [[Item.MagmaShard, 5, 9, 1], [Item.IronIngot, 2, 4, 1], [Item.Coin, 120, 200, 1]], boss: { moves: ['slam', 'summon'], loot: [[Item.EmberCore, 2, 3, 1]], respawnDays: 4 } });
def({ id: 'wraith_lord', name: '망령 군주', shape: 'biped', hp: 1500, damage: 28, reach: 3.0, cooldown: 1.2, speed: 5.0, sight: 40, width: 1.5, height: 3.6, color: 0x5a52b8, accent: 0xe8ecff, biomes: [], weight: 0, drops: [[Item.SoulDust, 5, 10, 1], [Item.Coin, 150, 260, 1]], boss: { moves: ['shoot', 'summon', 'slam'], loot: [[Item.WraithEssence, 2, 3, 1]], respawnDays: 4 } });

/** 바이옴마다 사는 보스 */
export const BOSS_OF: Record<LandBiomeId, string> = {
  start: 'slime_king',
  tropic: 'spider_queen',
  north: 'frost_wolf',
  volcano: 'lava_golem',
  reef: 'wraith_lord',
};

/** 바이옴에 사는 일반 몬스터와 비중 */
export function monstersOf(biome: LandBiomeId): MonsterDef[] {
  return Object.values(MONSTERS).filter((m) => m.biomes.includes(biome));
}

/** 보스가 부르는 졸개 */
export const MINION_OF: Record<string, string> = {
  slime_king: 'slime',
  spider_queen: 'spider',
  lava_golem: 'magmaling',
  wraith_lord: 'wraith',
};
