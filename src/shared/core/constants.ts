export const CHUNK_SIZE = 16;
export const CHUNK_VOLUME = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE;
export const WORLD_HEIGHT_CHUNKS = 8;
export const WORLD_HEIGHT = CHUNK_SIZE * WORLD_HEIGHT_CHUNKS; // 128

/** 수면 평면 높이. 물 블록은 y < SEA_LEVEL 을 채우고, 윗면은 SEA_Y + WATER_TOP 에 그려진다. */
export const SEA_LEVEL = 40;
export const SEA_Y = SEA_LEVEL - 1;
/** 물 블록 윗면이 블록 안에서 차지하는 높이 (마인크래프트처럼 살짝 낮게) */
export const WATER_TOP = 0.9;

/** 고정 시뮬레이션 틱. 서버/클라이언트가 같은 값을 쓴다. */
export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

/** 누적 피해(0~1)를 균열 단계(0~3)로: 체력이 25% 깎일 때마다 한 단계 */
export const crackStage = (dmg: number): number => (dmg <= 0 ? 0 : Math.min(3, Math.floor(dmg * 4)));
