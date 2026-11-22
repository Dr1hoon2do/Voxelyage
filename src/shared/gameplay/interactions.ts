/**
 * 상호작용 레지스트리: 조준한 대상에 '사용'(우클릭/놓기 버튼)을 했을 때 무슨 일이 일어나는가.
 *
 * 규칙은 matchers 우선순위 순으로 하나씩 보고, 처음 맞는 것을 실행한다. 아무것도 안 맞으면 null (기본 동작은 블록 놓기).
 * 새 상호작용(닻 내리기, 낚싯대 던지기, 제작대 열기 …)은 content/interactions.ts 에 defineInteraction 으로 더한다.
 * Sim 규칙만 건드리고 화면은 모른다: 결과의 type 으로 클라이언트가 효과를 정한다.
 */
import type { PlayerState } from '../player';
import type { Sim, Target } from '../sim';

export interface UseContext {
  sim: Sim;
  player: PlayerState;
  target: Target;
  /** 손에 든 아이템 (0 = 맨손) */
  held: number;
}

export interface UseResult {
  /** 'mounted' | 'dismount' | 'assembled' | 'failed' | … 클라이언트가 효과와 소리를 고르는 열쇠 */
  type: string;
  text: string;
  ok: boolean;
  /** 대상 id 등 부가 값 (거래: NPC id) */
  data?: number;
}

export interface Interaction {
  id: string;
  /** 클수록 먼저 본다 */
  priority: number;
  match(c: UseContext): boolean;
  run(c: UseContext): UseResult;
  /** 조준했을 때 HUD 에 띄울 안내 문구 (없으면 안내하지 않는다) */
  hint?(c: UseContext): string | null;
}

const list: Interaction[] = [];

export function defineInteraction(i: Interaction): Interaction {
  if (list.some((x) => x.id === i.id)) throw new Error(`상호작용 id ${i.id} 가 겹칩니다`);
  list.push(i);
  list.sort((a, b) => b.priority - a.priority);
  return i;
}

export const interactions = (): readonly Interaction[] => list;

/** 이 조준에 반응하는 첫 상호작용 */
export function findInteraction(c: UseContext): Interaction | null {
  for (const i of list) if (i.match(c)) return i;
  return null;
}

/** '사용'을 실행한다. 반응하는 상호작용이 없으면 null */
export function useTarget(c: UseContext): UseResult | null {
  return findInteraction(c)?.run(c) ?? null;
}

/** HUD 안내 문구 */
export function hintFor(c: UseContext): string | null {
  const i = findInteraction(c);
  return i?.hint ? i.hint(c) : null;
}
