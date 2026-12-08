/**
 * 육지 몬스터와 보스의 정의 (데이터). 새 몬스터는 MONSTERS 에 한 줄을 더하고, 바이옴(biomes)에 이름을 올리면 나온다.
 * 난이도는 바이옴에 따라 정해진다: 같은 몬스터라도 어느 바이옴에 나오느냐가 곧 난이도다 (world/landBiomes.ts).
 */
import { Item } from '../gameplay/content/itemIds';
import type { LandBiomeId } from '../world/landBiomes';

/** 몸 모양: 모델과 움직임이 달라진다 */
export type MonsterShape = 'blob' | 'quad' | 'biped' | 'spider' | 'giant';

/**
 * 공격 패턴 종류. 모든 공격은 준비(wind: 몸짓으로 미리 알린다) → 실행(act) → 마무리(rec: 빈틈) 순서로 진행한다.
 *   bite    머리를 내밀어 문다            swing   팔·몽둥이·검을 크게 휘두른다 (부채꼴)
 *   thrust  몽둥이·뿔을 앞으로 내지른다   leap    뛰어올라 덮친다 (착지 때 피해, 큰 놈은 땅이 패인다)
 *   charge  힘을 모았다 일직선으로 돌진한다 (벽에 부딪히면 잠깐 어지러워한다)
 *   slam    내려찍어 둘레를 쓸어 버린다 (땅이 패인다)
 *   throw   바위를 던진다                 rip     땅의 블록을 뜯어 던진다
 *   shoot   탄을 쏜다                     fan     탄을 부채꼴로 흩뿌린다
 *   summon  졸개를 부른다                 meteor  하늘에서 바위를 떨어뜨린다
 *   blink   플레이어 뒤로 순간이동한다
 */
export type AttackKind = 'bite' | 'swing' | 'thrust' | 'leap' | 'charge' | 'slam' | 'throw' | 'rip' | 'shoot' | 'fan' | 'summon' | 'meteor' | 'blink';

export interface AttackDef {
  kind: AttackKind;
  /** 이 거리(m) 사이에서 쓴다 */
  min: number;
  max: number;
  /** 준비, 실행, 마무리 시간 (초). 실행은 돌진·도약이면 움직이는 시간, 나머지는 순간 뒤의 여운 */
  wind: number;
  act: number;
  rec: number;
  /** 다시 쓰기까지 (초) */
  cd: number;
  /** 몬스터 기본 피해의 몇 배 */
  dmg: number;
  /** 범위 공격의 반지름(m) 또는 부채꼴 폭 */
  radius?: number;
  /** 개수(졸개, 바위, 탄) */
  n?: number;
}

const A = (kind: AttackKind, min: number, max: number, wind: number, act: number, rec: number, cd: number, dmg: number, extra: { radius?: number; n?: number } = {}): AttackDef => ({ kind, min, max, wind, act, rec, cd, dmg, ...extra });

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
  /** 공격 패턴: 거리와 쿨다운이 맞는 것 중에서 고른다 */
  attacks: AttackDef[];
  /** 이 거리(m)를 두고 싸운다 (원거리 몬스터). 없으면 다가붙는다 */
  keep?: number;
  /** 보스: 전용 드랍(꼭 나온다)과 다시 나오기까지의 게임 일수 */
  boss?: { loot: DropRule[]; respawnDays: number };
}

const common: DropRule[] = [[Item.Coin, 1, 4, 0.7]];

export const MONSTERS: Record<string, MonsterDef> = {};

function def(d: MonsterDef): void {
  MONSTERS[d.id] = d;
}

/* ---------- 일반 몬스터 ---------- */
def({ id: 'slime', name: '슬라임', shape: 'blob', hp: 24, damage: 5, reach: 1.3, cooldown: 1.4, speed: 2.6, sight: 14, width: 0.9, height: 0.8, color: 0x58c878, accent: 0xc8ffd8, biomes: ['start', 'tropic'], weight: 3, drops: [[Item.SlimeGel, 1, 2, 0.9], ...common], attacks: [A('leap', 0, 7, 0.55, 0.7, 0.6, 1.2, 1, { radius: 1.6 })] });
def({ id: 'goblin', name: '도깨비', shape: 'biped', hp: 36, damage: 8, reach: 1.6, cooldown: 1.1, speed: 3.6, sight: 18, width: 0.6, height: 1.3, color: 0x6a9a3a, accent: 0x7a5a2a, biomes: ['start', 'tropic', 'north'], weight: 3, drops: [[Item.GoblinTooth, 1, 2, 0.8], [Item.Coin, 2, 7, 0.8], [Item.Arrow, 1, 4, 0.2]], attacks: [A('thrust', 0, 2.6, 0.45, 0.12, 0.55, 0.6, 1), A('swing', 0, 2.4, 0.7, 0.15, 0.7, 1.5, 1.4, { radius: 100 })] });
def({ id: 'spider', name: '독거미', shape: 'spider', hp: 44, damage: 10, reach: 1.5, cooldown: 0.9, speed: 4.8, sight: 20, width: 1.1, height: 0.7, color: 0x3a2a44, accent: 0xd03a3a, biomes: ['tropic', 'volcano'], weight: 3, drops: [[Item.SpiderFang, 1, 2, 0.8], [Item.GrassStalk, 1, 3, 0.5], ...common], attacks: [A('bite', 0, 1.9, 0.2, 0.1, 0.3, 0.5, 0.8), A('leap', 3, 8, 0.4, 0.5, 0.5, 3, 1.2, { radius: 1.4 })] });
def({ id: 'boar', name: '멧돼지', shape: 'quad', hp: 50, damage: 10, reach: 1.5, cooldown: 1, speed: 3.4, sight: 20, width: 0.9, height: 0.9, color: 0x6a4a36, accent: 0xe8e0c8, biomes: ['start', 'tropic'], weight: 3, drops: [[Item.RawMeat, 1, 3, 0.9], [Item.Fur, 1, 1, 0.5], [Item.Coin, 1, 4, 0.5]], attacks: [A('charge', 4, 14, 0.9, 1.1, 1, 3.5, 1.6), A('thrust', 0, 1.9, 0.3, 0.12, 0.5, 0.8, 0.9)] });
def({ id: 'wolf', name: '늑대', shape: 'quad', hp: 55, damage: 11, reach: 1.6, cooldown: 0.9, speed: 6.2, sight: 24, width: 0.8, height: 0.95, color: 0x8a8f98, accent: 0x2c2f36, biomes: ['north'], weight: 4, drops: [[Item.WolfFang, 1, 2, 0.8], [Item.Fur, 1, 2, 0.8], [Item.RawMeat, 1, 2, 0.8]], attacks: [A('bite', 0, 2, 0.25, 0.1, 0.35, 0.6, 1), A('leap', 3, 9, 0.35, 0.45, 0.5, 2.5, 1.1, { radius: 1.4 })] });
def({ id: 'skeleton', name: '해골 전사', shape: 'biped', hp: 60, damage: 12, reach: 1.8, cooldown: 1.0, speed: 3.9, sight: 22, width: 0.6, height: 1.8, color: 0xe4e0d0, accent: 0x55505a, keep: 9, biomes: ['north', 'reef'], weight: 3, drops: [[Item.Bone, 1, 3, 0.9], [Item.Arrow, 2, 6, 0.5], [Item.Coin, 2, 8, 0.7]], attacks: [A('swing', 0, 2.4, 0.6, 0.15, 0.6, 1.2, 1, { radius: 90 }), A('shoot', 7, 18, 0.8, 0.1, 0.6, 2.8, 0.9)] });
def({ id: 'magmaling', name: '용암 슬라임', shape: 'blob', hp: 80, damage: 14, reach: 1.4, cooldown: 1.2, speed: 3.0, sight: 16, width: 1.1, height: 1.0, color: 0xd84a1a, accent: 0xffd070, biomes: ['volcano'], weight: 4, drops: [[Item.MagmaShard, 1, 2, 0.8], [Item.Sulfur, 1, 2, 0.4], ...common], attacks: [A('leap', 0, 7, 0.5, 0.7, 0.6, 2, 1, { radius: 2.4 })] });
def({ id: 'golem', name: '돌 골렘', shape: 'giant', hp: 220, damage: 22, reach: 2.2, cooldown: 1.8, speed: 2.4, sight: 18, width: 1.3, height: 2.6, color: 0x7a7a80, accent: 0xe8a030, biomes: ['volcano', 'reef'], weight: 2, drops: [[Item.Stone, 2, 5, 1], [Item.IronOre, 1, 3, 0.6], [Item.Coin, 5, 15, 0.8]], attacks: [A('swing', 0, 3.2, 0.8, 0.2, 0.9, 1.8, 1, { radius: 120 }), A('rip', 6, 18, 1, 0.1, 0.8, 4.5, 0.8), A('slam', 0, 4.5, 1, 0.2, 1.2, 6, 1.2, { radius: 4 })] });
def({ id: 'wraith', name: '망령', shape: 'biped', hp: 90, damage: 16, reach: 1.8, cooldown: 1.0, speed: 4.4, sight: 26, width: 0.7, height: 1.9, color: 0x8890d8, accent: 0xe8ecff, keep: 8, biomes: ['reef'], weight: 4, drops: [[Item.SoulDust, 1, 3, 0.8], [Item.Coin, 4, 12, 0.8]], attacks: [A('shoot', 5, 20, 0.6, 0.1, 0.5, 2.2, 0.9), A('blink', 6, 16, 0.5, 0.1, 0.3, 6, 0)] });

/* ---------- 바이옴 보스: 바이옴마다 하나, 전용 재료가 꼭 나온다 ---------- */
def({ id: 'slime_king', name: '슬라임 왕', shape: 'blob', hp: 340, damage: 14, reach: 2.4, cooldown: 1.6, speed: 3.2, sight: 30, width: 2.6, height: 2.2, color: 0x3fb86a, accent: 0xf2c230, biomes: [], weight: 0, drops: [[Item.SlimeGel, 4, 8, 1], [Item.Coin, 40, 80, 1]], attacks: [A('leap', 2, 12, 0.8, 1, 1, 3, 1.3, { radius: 4 }), A('slam', 0, 4, 0.7, 0.2, 1, 5, 1.2, { radius: 5 }), A('summon', 0, 40, 0.8, 0.1, 0.8, 9, 0, { n: 2 })], boss: { loot: [[Item.RoyalGel, 2, 3, 1]], respawnDays: 3 } });
def({ id: 'spider_queen', name: '거미 여왕', shape: 'spider', hp: 560, damage: 18, reach: 2.6, cooldown: 1.0, speed: 5.4, sight: 34, width: 2.4, height: 1.5, color: 0x2c1f38, accent: 0xb04ae0, biomes: [], weight: 0, drops: [[Item.SpiderFang, 4, 8, 1], [Item.Coin, 60, 110, 1]], attacks: [A('charge', 5, 16, 0.7, 0.9, 0.9, 5, 1.4), A('leap', 3, 10, 0.4, 0.6, 0.5, 3, 1.2, { radius: 2 }), A('bite', 0, 3, 0.2, 0.1, 0.4, 0.8, 1), A('summon', 0, 40, 0.8, 0.1, 0.8, 10, 0, { n: 2 }), A('shoot', 8, 24, 0.7, 0.1, 0.6, 4, 0.6)], boss: { loot: [[Item.QueenFang, 2, 3, 1]], respawnDays: 3 } });
def({ id: 'frost_wolf', name: '서리 늑대왕', shape: 'quad', hp: 760, damage: 22, reach: 2.8, cooldown: 0.9, speed: 6.8, sight: 36, width: 1.7, height: 1.9, color: 0xc8dcea, accent: 0x6ab0e0, biomes: [], weight: 0, drops: [[Item.WolfFang, 4, 8, 1], [Item.Fur, 3, 6, 1], [Item.Coin, 80, 140, 1]], attacks: [A('charge', 5, 18, 0.6, 1, 0.8, 4, 1.3), A('bite', 0, 3.2, 0.25, 0.1, 0.4, 0.7, 1), A('slam', 0, 5, 0.8, 0.2, 1, 7, 1, { radius: 5 }), A('summon', 0, 40, 0.8, 0.1, 0.8, 12, 0, { n: 2 })], boss: { loot: [[Item.FrostFang, 2, 3, 1]], respawnDays: 3 } });
def({ id: 'lava_golem', name: '용암 골렘', shape: 'giant', hp: 1100, damage: 30, reach: 3.4, cooldown: 1.8, speed: 3.0, sight: 34, width: 3.0, height: 5.0, color: 0x4a3a3a, accent: 0xff7a1a, biomes: [], weight: 0, drops: [[Item.MagmaShard, 5, 9, 1], [Item.IronIngot, 2, 4, 1], [Item.Coin, 120, 200, 1]], attacks: [A('swing', 0, 4.5, 0.9, 0.2, 1, 2, 1, { radius: 130 }), A('rip', 7, 24, 1.1, 0.1, 0.8, 4, 0.8, { n: 3 }), A('slam', 0, 6, 1.1, 0.2, 1.2, 6, 1.2, { radius: 6 }), A('meteor', 8, 30, 1.3, 1.5, 1.2, 11, 1, { n: 4 })], boss: { loot: [[Item.EmberCore, 2, 3, 1]], respawnDays: 4 } });
def({ id: 'wraith_lord', name: '망령 군주', shape: 'biped', hp: 1500, damage: 28, reach: 3.0, cooldown: 1.2, speed: 5.0, sight: 40, width: 1.5, height: 3.6, color: 0x5a52b8, accent: 0xe8ecff, keep: 9, biomes: [], weight: 0, drops: [[Item.SoulDust, 5, 10, 1], [Item.Coin, 150, 260, 1]], attacks: [A('swing', 0, 3.6, 0.7, 0.15, 0.7, 2, 1, { radius: 140 }), A('fan', 4, 24, 0.8, 0.1, 0.7, 3.5, 0.7, { n: 5 }), A('blink', 5, 20, 0.6, 0.1, 0.4, 7, 0), A('summon', 0, 40, 0.8, 0.1, 0.8, 12, 0, { n: 2 }), A('meteor', 8, 30, 1.2, 1.2, 1, 12, 0.9, { n: 4 })], boss: { loot: [[Item.WraithEssence, 2, 3, 1]], respawnDays: 4 } });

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
  frost_wolf: 'wolf',
  spider_queen: 'spider',
  lava_golem: 'magmaling',
  wraith_lord: 'wraith',
};
