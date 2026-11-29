/**
 * 바다 바이옴 5개. 월드 중심(시작 대륙)에서 멀어질수록 위험해지고, 바이옴마다 대륙의 지형과 광물, NPC 배의 구성이 다르다.
 *   start    시작 해역: 시작 대륙에서 500 m 안. 해적 없음, 해군이 가끔 순찰한다
 *   tropic   열대 군도 (외곽): 야자수와 대나무, 산호와 진주, 향신료. 소형 해적 위주
 *   north    북쪽 침엽 해역 (외곽): 소나무, 구리 광석. 소형과 중형 해적
 *   volcano  화산 해역 (위험): 검은 암석, 황과 철광석. 중형과 대형 해적
 *   reef     폭풍 암초 해역 (위험): 암초와 난파선, 보물 상자. 중형과 대형 해적
 * 외곽(대륙 한 칸 거리)과 위험 해역(그 밖)은 2400 m 구획마다 시드로 두 바이옴 중 하나가 정해진다.
 */
import { CONFIG } from '../core/config';
import { hash2 } from '../core/noise';

export type SeaBiomeId = 'start' | 'tropic' | 'north' | 'volcano' | 'reef';

export interface SeaBiome {
  id: SeaBiomeId;
  name: string;
  /** 0 시작, 1 외곽, 2 위험 */
  danger: 0 | 1 | 2;
  /** NPC 배가 나타날 때 종류의 상대 비율: 상선, 해적, 해군 */
  kinds: { merchant: number; pirate: number; navy: number };
  /** 해적과 해군의 크기 비율: 소형, 중형, 대형 */
  sizes: [number, number, number];
}

export const SEA_BIOMES: Record<SeaBiomeId, SeaBiome> = {
  start: { id: 'start', name: '시작 해역', danger: 0, kinds: { merchant: 0.78, pirate: 0, navy: 0.22 }, sizes: [1, 0, 0] },
  tropic: { id: 'tropic', name: '열대 군도', danger: 1, kinds: { merchant: 0.62, pirate: 0.3, navy: 0.08 }, sizes: [70, 28, 2] },
  north: { id: 'north', name: '북쪽 침엽 해역', danger: 1, kinds: { merchant: 0.58, pirate: 0.34, navy: 0.08 }, sizes: [50, 45, 5] },
  volcano: { id: 'volcano', name: '화산 해역', danger: 2, kinds: { merchant: 0.3, pirate: 0.66, navy: 0.04 }, sizes: [20, 55, 25] },
  reef: { id: 'reef', name: '폭풍 암초 해역', danger: 2, kinds: { merchant: 0.2, pirate: 0.8, navy: 0 }, sizes: [0, 40, 60] },
};

/** 시작 해역의 반지름: 시작 대륙의 기본 반지름 + 500 m */
export const START_RADIUS = CONFIG.world.continent.origin.radius + 500;
/** 바이옴을 가르는 구획의 한 변 (대륙 후보 지역과 같다) */
const CELL = CONFIG.world.continent.spacing;

export function seaBiomeAt(seed: number, x: number, z: number): SeaBiomeId {
  if (Math.hypot(x, z) < START_RADIUS) return 'start';
  const cx = Math.round(x / CELL), cz = Math.round(z / CELL);
  const flip = hash2(cx, cz, seed + 5051) < 0.5;
  if (Math.max(Math.abs(cx), Math.abs(cz)) <= 1) return flip ? 'tropic' : 'north';
  return flip ? 'volcano' : 'reef';
}
