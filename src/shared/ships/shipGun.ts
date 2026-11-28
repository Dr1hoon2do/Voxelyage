/**
 * 해적선 대포의 힘과 탄약. 해적선마다 하나씩 다르게 정해진다 (SeaTraffic.spawn).
 *   rock    돌덩이 포탄: 화약이 없어 약하고, 장전이 느리고, 탄이 적다. 초반에 만나는 대부분의 해적
 *   iron    쇠 포탄: 보통
 *   powder  화약이 든 포탄: 강하다. 탄도 많고 장전도 빠르지만, 그래도 쏘다가 쉬는 시간이 있다
 * 탄은 한정돼 있어서 다 쏘면 더 못 쏘고(승선전으로 넘어간다), 몇 발 쏘고 나면 한동안 쉰다.
 */
export type GunTier = 'rock' | 'iron' | 'powder';

export interface GunSpec {
  tier: GunTier;
  label: string;
  /** 폭발 피해 / 반경 */
  damage: number;
  radius: number;
  /** 포 한 문이 한 발 쏜 뒤 더 기다리는 시간 (초). 기본 장전 시간에 더한다 */
  reload: number;
  /** 가진 탄 수와, 연속으로 쏘는 수(그다음은 rest 초 쉰다) */
  ammo: number;
  volley: number;
  rest: number;
}

export const GUN_SPECS: Record<GunTier, GunSpec> = {
  rock: { tier: 'rock', label: '돌 포탄', damage: 28, radius: 1.5, reload: 4.5, ammo: 6, volley: 2, rest: 14 },
  iron: { tier: 'iron', label: '쇠 포탄', damage: 55, radius: 2.1, reload: 3, ammo: 10, volley: 3, rest: 10 },
  powder: { tier: 'powder', label: '화약 포탄', damage: 85, radius: 2.6, reload: 2, ammo: 9, volley: 3, rest: 8 },
};

/** 배에 붙는 대포 상태 (저장하지 않는다) */
export interface ShipGun {
  spec: GunSpec;
  ammo: number;
  /** 이번 연속 사격에서 쏜 수 */
  shots: number;
  /** 이 시각(sim.time)까지는 쉰다 */
  restUntil: number;
}

export const newShipGun = (tier: GunTier): ShipGun => ({ spec: GUN_SPECS[tier], ammo: GUN_SPECS[tier].ammo, shots: 0, restUntil: 0 });

/** 0~1 값으로 정한다: 돌 60%, 쇠 28%, 화약 12% */
export const gunTierFor = (u: number): GunTier => (u < 0.6 ? 'rock' : u < 0.88 ? 'iron' : 'powder');
