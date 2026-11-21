export const CHUNK_SIZE = 16;
export const CHUNK_VOLUME = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE;
export const WORLD_HEIGHT_CHUNKS = 8;
export const WORLD_HEIGHT = CHUNK_SIZE * WORLD_HEIGHT_CHUNKS; // 128
export const SEA_LEVEL = 40;

/** 고정 시뮬레이션 틱. 서버/클라이언트가 같은 값을 쓴다. */
export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;
