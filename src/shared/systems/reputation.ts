/**
 * ReputationSystem — 세력과의 평판. 평판이 높으면 상인이 값을 깎아 주고, 아주 나쁘면 거래를 거절한다.
 *   merchants 상인 길드: 상인·상선을 해치면 크게 깎이고, 의뢰를 마치면 오른다
 *   pirates   해적: 해적을 쓰러뜨릴수록 미움을 산다 (지금은 기록만)
 */
import type { LivingEntity } from '../entity/livingEntity';
import { CrewMember } from '../entity/crewMember';
import { Npc } from '../npc/npc';
import { isNavyTeam } from '../combat/teams';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export const REP_MIN = -100;
export const REP_MAX = 100;
/** 이 아래면 상인이 거래를 거절한다 */
export const REFUSE_BELOW = -50;

export const FACTION_NAME: Record<string, string> = { merchants: '상인 길드', pirates: '해적', guild: '모험가 길드' };

export function repTitle(v: number): string {
  if (v >= 60) return '존경';
  if (v >= 25) return '호의적';
  if (v > -25) return '보통';
  if (v > REFUSE_BELOW) return '경계';
  return '적대';
}

export class ReputationSystem {
  constructor(private readonly sim: Sim) {}

  get(playerId: number, faction: string): number {
    return this.sim.progress.of(playerId).rep[faction] ?? 0;
  }

  add(playerId: number, faction: string, delta: number, why = ''): void {
    const pr = this.sim.progress.of(playerId);
    const before = pr.rep[faction] ?? 0;
    const v = Math.max(REP_MIN, Math.min(REP_MAX, before + delta));
    pr.rep[faction] = v;
    if (why && Math.round(v) !== Math.round(before)) this.sim.events.push(playerId, `${FACTION_NAME[faction] ?? faction} 평판 ${delta > 0 ? '+' : ''}${delta} (${why})`, delta > 0 ? 'good' : 'bad');
  }

  /** 플레이어가 살 때 값 배율 (평판이 높으면 싸다) */
  buyMul(p: PlayerState, faction = 'merchants'): number {
    return Math.max(0.8, Math.min(1.35, 1 - this.get(p.id, faction) * 0.002));
  }

  /** 플레이어가 팔 때 값 배율 (평판이 높으면 더 쳐 준다) */
  sellMul(p: PlayerState, faction = 'merchants'): number {
    return Math.max(0.85, Math.min(1.2, 1 + this.get(p.id, faction) * 0.0015));
  }

  refuses(p: PlayerState, faction = 'merchants'): boolean {
    return this.get(p.id, faction) <= REFUSE_BELOW;
  }

  /** 생명체가 죽었을 때: 죽인 플레이어(또는 그의 선원)의 평판에 반영한다 */
  onKill(victim: LivingEntity, byPlayer: number): void {
    if (!byPlayer) return;
    const isMerchantFolk = (victim instanceof Npc && victim.merchant) || (victim instanceof CrewMember && victim.team === 'merchant');
    if (isMerchantFolk) this.add(byPlayer, 'merchants', -20, '상인을 해쳤다');
    else if (victim instanceof CrewMember && isNavyTeam(victim.team)) this.add(byPlayer, 'merchants', -15, '해군을 해쳤다');
    else if (victim instanceof CrewMember && victim.team === 'pirate') {
      this.add(byPlayer, 'pirates', -1);
      this.add(byPlayer, 'merchants', 1);
    }
  }
}
