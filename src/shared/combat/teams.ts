/**
 * 편(team)과 적대 관계. 같은 편끼리는 서로 공격하지 않고, 적대 관계인 편의 것만 자동으로 노린다.
 *   player   플레이어와 그의 선원
 *   pirate   해적
 *   merchant 상인·상선 (중립: 먼저 건드리지 않는다)
 *   wild     야생 동물
 */
const HOSTILE: Record<string, string[]> = {
  player: ['pirate'],
  pirate: ['player', 'merchant'],
  merchant: [],
  wild: [],
};

/** a 편이 b 편을 적으로 보나 (대칭이 아니다: 해적은 상인을 노리지만 상인은 먼저 덤비지 않는다) */
export function isHostile(a: string, b: string): boolean {
  if (a === b) return false;
  return HOSTILE[a]?.includes(b) ?? false;
}

/** 서로 같은 편(또는 같은 진영)인가 — 폭발·유탄 피해 제외에 쓴다 */
export const isAlly = (a: string, b: string): boolean => a === b;
