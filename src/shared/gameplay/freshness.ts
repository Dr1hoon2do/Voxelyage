/**
 * 신선도: 배치 키(batch.ts)의 만든 시각과 월드 시계의 지금을 견줘서 상태를 정한다.
 * 유통기한 = 아이템 정의의 shelfLife(게임 일수). 시간을 줄여 가는 상태는 어디에도 저장하지 않는다.
 */
import { ITEMS } from './itemRegistry';
import { baseOf, stampOf } from './batch';

export type Stage = 'lasting' | 'fresh' | 'aging' | 'stale' | 'rotten';

/** 남은 수명 비율 (1 = 방금 만듦, 0 = 다 됨). 상하지 않는 것이면 null */
export function remaining(key: number, nowHour: number): number | null {
  const life = ITEMS[key]?.shelfLife;
  const born = stampOf(key);
  if (!life || born < 0) return null;
  return Math.max(0, 1 - (nowHour - born) / (life * 24));
}

/** 남은 수명이 이만큼 아래면 한 단계씩 떨어진다 */
export const STAGE_AGING = 0.5;
export const STAGE_STALE = 0.2;

export function stageOf(key: number, nowHour: number): Stage {
  const r = remaining(key, nowHour);
  if (r === null) return 'lasting';
  if (r <= 0) return 'rotten';
  if (r < STAGE_STALE) return 'stale';
  if (r < STAGE_AGING) return 'aging';
  return 'fresh';
}

const STAGE_NAME: Record<Stage, string> = { lasting: '', fresh: '신선', aging: '보통', stale: '상함', rotten: '썩음' };

/** 남은 게임 일수 (상하지 않으면 null) */
export function daysLeft(key: number, nowHour: number): number | null {
  const life = ITEMS[key]?.shelfLife;
  const born = stampOf(key);
  if (!life || born < 0) return null;
  return Math.max(0, life - (nowHour - born) / 24);
}

/** 먹었을 때 영양에 곱하는 배율: 상하기 시작하면 줄어든다 */
export function nutritionFactor(stage: Stage): number {
  return stage === 'stale' ? 0.6 : stage === 'rotten' ? 0 : 1;
}

/** 표시 이름: '구운 생선 (신선 · 2.4일)' */
export function itemLabel(key: number, nowHour: number | null): string {
  const d = ITEMS[key];
  const name = d?.name ?? '?';
  if (nowHour === null) return name;
  const left = daysLeft(key, nowHour);
  if (left === null) return name;
  const st = stageOf(key, nowHour);
  return `${name} (${STAGE_NAME[st]} · ${left < 0.1 ? '곧' : `${left.toFixed(1)}일`})`;
}

/** 짧은 이름 (핫바): 신선하면 이름만, 늙기 시작하면 상태를 덧붙인다 */
export function shortLabel(key: number, nowHour: number | null): string {
  const name = ITEMS[key]?.name ?? '?';
  if (nowHour === null) return name;
  const st = stageOf(key, nowHour);
  return st === 'aging' || st === 'stale' || st === 'rotten' ? `${name}·${STAGE_NAME[st]}` : name;
}

export { baseOf };
