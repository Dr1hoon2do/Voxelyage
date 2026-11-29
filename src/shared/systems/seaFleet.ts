/**
 * 바다 NPC 배의 구성 규칙 (내용): 크기별 선원 수, 무기, 성향 비율, 대포, 전리품, 돛 색.
 * 배를 움직이는 일은 seaTraffic.ts, 선체 설계는 ships/seaHulls.ts 에 있다.
 */
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import type { GunTier } from '../ships/shipGun';
import type { HullSize } from '../ships/seaHulls';

export type Ranged = 'none' | 'bow' | 'gun';
/** NPC 배가 속한 편: 상선, 중립 해적, 적대 해적, 해군 (공격받으면 navy_h) */
export type FleetTeam = 'merchant' | 'pirate_n' | 'pirate' | 'navy' | 'navy_h';

/** 돛 색: 상선은 기본 천 색(0), 중립 해적 황토, 적대 해적 검정, 해군 파랑. 성향이 바뀌어도 그대로다 */
export const SAIL_TINT = { merchant: 0, pirate_n: 0xb98a3e, pirate: 0x202024, navy: 0x2f5fb0 } as const;
export const FLEET_SIZES: HullSize[] = ['small', 'medium', 'large'];

/** 크기를 가중치(소, 중, 대)로 고른다. u: 0~1 */
export function pickSize(u: number, w: [number, number, number]): HullSize {
  const sum = w[0] + w[1] + w[2];
  let t = u * sum;
  for (let i = 0; i < 3; i++) {
    if (t < w[i]) return FLEET_SIZES[i];
    t -= w[i];
  }
  return 'small';
}

/** 크기에 따른 상대 스폰 빈도: 클수록 드물다 */
export const SPAWN_FREQ: Record<HullSize, number> = { small: 1, medium: 0.6, large: 0.25 };

/** 해적선의 중립 비율 (나머지는 적대) */
export const NEUTRAL_RATE: Record<HullSize, number> = { small: 0.9, medium: 0.65, large: 0.8 };

/** 해적선 선원 수: 소형 2~3, 중형 4~5, 대형 8~12. 해군은 같은 크기에서 조금 더 많다 */
export function crewCount(size: HullSize, navy: boolean, u: number): number {
  const [lo, hi] = size === 'small' ? [2, 3] : size === 'medium' ? [4, 5] : [8, 12];
  const n = lo + Math.floor(u * (hi - lo + 1));
  return navy ? Math.min(hi, n + (size === 'small' ? 1 : 0)) : n;
}

/**
 * 선원 i 의 원거리 무기. 소형과 중형은 칼 또는 활이고 중형의 우두머리(i = 0)는 낮은 확률로 권총을 가진다.
 * 대형은 대부분 권총과 칼이다. 해군은 총을 더 많이 든다.
 */
export function crewRanged(size: HullSize, navy: boolean, i: number, u: number): Ranged {
  if (navy) return u < (size === 'small' ? 0.4 : size === 'medium' ? 0.7 : 0.9) ? 'gun' : 'none';
  if (size === 'large') return u < 0.75 ? 'gun' : 'none';
  if (size === 'medium' && i === 0 && u < 0.15) return 'gun';
  return u < 0.5 ? 'bow' : 'none';
}

/** 배의 대포 힘. 클수록 강하다 (ships/shipGun.ts) */
export function gunTierOf(size: HullSize, navy: boolean, u: number): GunTier {
  if (navy) return size === 'small' ? 'iron' : size === 'medium' ? (u < 0.7 ? 'iron' : 'powder') : 'powder';
  if (size === 'large') return u < 0.4 ? 'iron' : 'powder';
  return u < 0.6 ? 'rock' : u < 0.88 ? 'iron' : 'powder';
}

/** 해군 선박 이름 */
export const NAVY_NAMES: Record<HullSize, string> = { small: '순찰정', medium: '호위함', large: '전열함' };

export interface LootRoll {
  coins: number;
  items: [number, number][];
}

/** 쓰러뜨린 NPC 배의 전리품: 클수록 좋다. 적대 해적은 해적 표식도 남긴다 */
export function shipLoot(size: HullSize, team: FleetTeam, n: number, seed: number): LootRoll {
  const r = (k: number) => hash2(n, k, seed);
  const items: [number, number][] = [];
  let coins = 0;
  if (team === 'merchant') return { coins: 20, items: [[Item.Cloth, 3]] };
  if (size === 'small') {
    coins = 15 + Math.floor(r(1) * 26);
    items.push([Item.Plank, 2], [Item.GrassRope, 2]);
    if (r(2) < 0.5) items.push([Item.SmokedFish, 1]);
  } else if (size === 'medium') {
    coins = 60 + Math.floor(r(1) * 91);
    items.push([Item.Gunpowder, 4], [Item.Cannonball, 3], [Item.Bullet, 12], [Item.Plank, 4], [Item.Arrow, 8]);
    if (r(2) < 0.5) items.push([Item.TreasureMap, 1]);
  } else {
    coins = 200 + Math.floor(r(1) * 251);
    items.push([Item.IronIngot, 4], [Item.Gunpowder, 10], [Item.Cannonball, 6], [Item.Bullet, 24], [Item.TreasureMap, 1]);
    if (r(2) < 0.4) items.push([Item.Cutlass, 1]);
    if (r(3) < 0.4) items.push([Item.Pistol, 1]);
    if (r(4) < 0.12) items.push([Item.Cannon, 1]);
  }
  if (team === 'pirate') items.push([Item.PirateMark, size === 'small' ? 1 : size === 'medium' ? 2 : 3]);
  return { coins, items };
}
