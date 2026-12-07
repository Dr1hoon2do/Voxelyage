/**
 * 편(team)과 적대 관계. 같은 편끼리는 서로 공격하지 않고, 적대 관계인 편의 것만 자동으로 노린다.
 *   player      플레이어와 그의 선원
 *   pirate      적대 해적 (플레이어, 상선, 해군을 노린다)
 *   pirate_n    중립 해적 (먼저 건드리지 않고, 해군이 오면 피한다. 맞으면 반격한다)
 *   navy        해군 (모든 해적을 노린다. 플레이어에게는 우호적)
 *   navy_h      플레이어에게 공격받아 적대가 된 해군
 *   merchant    상인·상선 (중립: 먼저 건드리지 않는다)
 *   wild        야생 동물
 *   monster     육지 몬스터와 보스 (플레이어만 노린다)
 */
const HOSTILE: Record<string, string[]> = {
  player: ['pirate', 'navy_h', 'monster'],
  pirate: ['player', 'merchant', 'navy', 'navy_h'],
  pirate_n: ['navy'],
  navy: ['pirate', 'pirate_n'],
  navy_h: ['player', 'pirate', 'pirate_n'],
  merchant: [],
  wild: [],
  monster: ['player'],
};

/** a 편이 b 편을 적으로 보나 (대칭이 아니다: 해적은 상인을 노리지만 상인은 먼저 덤비지 않는다) */
export function isHostile(a: string, b: string): boolean {
  if (a === b) return false;
  return HOSTILE[a]?.includes(b) ?? false;
}

/** 서로 같은 편(또는 같은 진영)인가 — 폭발·유탄 피해 제외에 쓴다 */
export const isAlly = (a: string, b: string): boolean => a === b;

/** 해적인 편인가 (적대든 중립이든) */
export const isPirateTeam = (t: string): boolean => t === 'pirate' || t === 'pirate_n';
/** 해군인 편인가 (적대로 돌아섰어도) */
export const isNavyTeam = (t: string): boolean => t === 'navy' || t === 'navy_h';
