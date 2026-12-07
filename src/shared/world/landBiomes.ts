/**
 * 육지 바이옴 (월드 생성 v4). 땅 위의 구역은 불규칙한 조각(보로노이)으로 나뉘고, 조각마다 바이옴 하나가 정해진다.
 * 난이도는 바이옴 종류에 따라 정해진다 (시작점에서의 거리와 상관없다). 시작 둘레는 언제나 평원이다.
 *   start    푸른 평원: 슬라임과 도깨비. 보스는 슬라임 왕
 *   tropic   열대 정글: 독거미, 도깨비. 보스는 거미 여왕
 *   north    북쪽 침엽수림: 늑대, 해골. 보스는 서리 늑대왕
 *   volcano  화산 지대: 용암 슬라임, 거미, 골렘. 보스는 용암 골렘
 *   reef     암초 황무지: 해골, 망령, 골렘. 보스는 망령 군주
 * 바이옴 id 는 바다 바이옴(seaBiomes.ts)과 같은 이름을 써서 대륙의 지표와 광물 규칙을 그대로 쓴다.
 */
import { hash2 } from '../core/noise';
import type { SeaBiomeId } from './seaBiomes';

export type LandBiomeId = SeaBiomeId;

export interface LandBiome {
  id: LandBiomeId;
  name: string;
  /** 난이도 단계 0~3: 몬스터의 수와 강함 */
  tier: 0 | 1 | 2 | 3;
}

export const LAND_BIOMES: Record<LandBiomeId, LandBiome> = {
  start: { id: 'start', name: '푸른 평원', tier: 0 },
  tropic: { id: 'tropic', name: '열대 정글', tier: 1 },
  north: { id: 'north', name: '북쪽 침엽수림', tier: 1 },
  volcano: { id: 'volcano', name: '화산 지대', tier: 2 },
  reef: { id: 'reef', name: '암초 황무지', tier: 3 },
};

/** 바이옴 조각이 놓이는 격자 한 칸의 한 변 (m). 조각 하나가 대략 이 정도 크기다 */
export const BIOME_CELL = 640;
/** 이 반지름 안은 늘 평원 (시작 마을과 첫 사냥터) */
export const SAFE_RADIUS = 520;

const PICK: [LandBiomeId, number][] = [['start', 0.26], ['tropic', 0.2], ['north', 0.2], ['volcano', 0.17], ['reef', 0.17]];

/** 격자 칸 (cx,cz) 의 조각 중심 (칸의 한가운데에서 조금 흩어진다). 원점 칸은 정확히 원점 */
export function biomeSite(seed: number, cx: number, cz: number): { x: number; z: number } {
  if (cx === 0 && cz === 0) return { x: 0, z: 0 };
  return { x: (cx + (hash2(cx, cz, seed + 6101) - 0.5) * 0.6) * BIOME_CELL, z: (cz + (hash2(cx, cz, seed + 6103) - 0.5) * 0.6) * BIOME_CELL };
}

export function biomeOfCell(seed: number, cx: number, cz: number): LandBiomeId {
  if (cx === 0 && cz === 0) return 'start';
  let r = hash2(cx, cz, seed + 6107);
  for (const [id, w] of PICK) {
    if (r < w) return id;
    r -= w;
  }
  return 'start';
}

/** 가장 가까운 조각 중심의 격자 칸 */
export function biomeCellAt(seed: number, x: number, z: number): { cx: number; cz: number } {
  const bx = Math.round(x / BIOME_CELL), bz = Math.round(z / BIOME_CELL);
  let best = { cx: bx, cz: bz };
  let bd = Infinity;
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) {
      const s = biomeSite(seed, bx + dx, bz + dz);
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = { cx: bx + dx, cz: bz + dz };
      }
    }
  return best;
}

export function landBiomeAt(seed: number, x: number, z: number): LandBiomeId {
  if (x * x + z * z < SAFE_RADIUS * SAFE_RADIUS) return 'start';
  const c = biomeCellAt(seed, x, z);
  return biomeOfCell(seed, c.cx, c.cz);
}
