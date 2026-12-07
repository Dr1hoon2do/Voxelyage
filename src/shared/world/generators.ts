/** 월드 생성기 선택: 규칙 버전에 맞는 생성기를 만든다. 저장에 버전이 기록되어 이전 저장은 이전 규칙으로 열린다. */
import { WorldGen, type WorldGenerator } from './worldgen';
import { WorldGen2 } from './worldgen2';

/** 새 게임이 쓰는 월드 생성 규칙 버전 (1: 작은 섬, 2: 대륙과 생물군계, 3: 바다 바이옴별 지형과 광물, 4: 넓은 땅과 육지 바이옴) */
export const LATEST_GEN_VERSION = 4;

export function createWorldGen(seed: number, version = 1): WorldGenerator {
  return version >= 2 ? new WorldGen2(seed, version >= 3, version >= 4) : new WorldGen(seed);
}
