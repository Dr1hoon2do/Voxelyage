/**
 * 아이템 배치 키: 유통기한이 있는 아이템은 '언제 만들어졌나'를 키에 함께 담는다.
 *
 *   키 = 기본 아이템 id + (만든 시각 + 1) × BATCH_SPAN
 *
 * 만든 시각은 월드 시계의 게임 시간 수(WorldClock.hourStamp)다. 같은 시각에 만든 것끼리만 한 더미로 쌓이고,
 * 아이템마다 시간을 줄이는 대신 '지금 − 만든 시각'으로 나이를 계산한다. 유통기한이 없는 아이템의 키는 기본 id 그대로다.
 * 기본 id 는 BATCH_SPAN 보다 작아야 한다.
 */
export const BATCH_SPAN = 1000;

/** 이 키가 배치 키(만든 시각이 붙은 것)인가 */
export const isBatchKey = (key: number): boolean => key >= BATCH_SPAN;

/** 키에서 기본 아이템 id */
export const baseOf = (key: number): number => key % BATCH_SPAN;

/** 키에서 만든 시각 (게임 시간 수). 시각이 없으면 -1 */
export const stampOf = (key: number): number => Math.floor(key / BATCH_SPAN) - 1;

/** 기본 id 와 만든 시각으로 키를 만든다 */
export const batchKey = (base: number, stamp: number): number => base + (stamp + 1) * BATCH_SPAN;
