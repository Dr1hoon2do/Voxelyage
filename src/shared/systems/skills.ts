/**
 * SkillSystem — 숙련: 경험치 얻기, 레벨 효과 값, 사망 손실. 모든 규칙은 호스트(Sim)에서 돈다.
 * 레벨이 수치에 주는 영향은 여기의 값 함수(mul, chance, cost)만 거쳐 정해진다.
 */
import { hash2 } from '../core/noise';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';
import { SKILLS, SKILL_BY_ID, addXp, levelChance, levelCostMul, levelMul, type SkillId, type SkillState } from '../skills/skillDefs';

export class SkillSystem {
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  private table(p: PlayerState): Record<string, SkillState> {
    return this.sim.progress.of(p.id).skills;
  }

  level(p: PlayerState, id: SkillId): number {
    return this.table(p)[id]?.lv ?? 0;
  }

  state(p: PlayerState, id: SkillId): SkillState {
    return this.table(p)[id] ?? { lv: 0, xp: 0 };
  }

  /** 그 분야의 행동을 했다: 경험치를 쌓고 레벨이 오르면 알린다. 크리에이티브에서는 쌓이지 않는다 */
  gain(p: PlayerState, id: SkillId, xp: number): void {
    if (this.sim.creative || p.dead || xp <= 0) return;
    const t = this.table(p);
    const s = (t[id] ??= { lv: 0, xp: 0 });
    if (addXp(s, xp) > 0) this.sim.events.push(p.id, `${SKILL_BY_ID[id].name} 레벨 ${s.lv}`, 'good');
  }

  /** 레벨 하나당 per 만큼 늘어나는 배율 */
  mul(p: PlayerState, id: SkillId, per = 0.05): number {
    return levelMul(this.level(p, id), per);
  }

  /** 소모 배율 (레벨이 높을수록 적게 든다) */
  cost(p: PlayerState, id: SkillId, per = 0.04): number {
    return levelCostMul(this.level(p, id), per);
  }

  /** 레벨이 주는 확률 효과가 이번에 터졌나 (결정적 난수: 시드와 호출 순서) */
  roll(p: PlayerState, id: SkillId, per: number): boolean {
    const c = levelChance(this.level(p, id), per);
    return c > 0 && hash2(this.seq++, p.id * 31 + Math.floor(this.sim.time * 13), this.sim.seed + 5303) < c;
  }

  /** 쓰러지면 모든 분야에서 다음 레벨까지 쌓아 둔 경험치를 잃는다 (레벨은 그대로) */
  onDeath(p: PlayerState): void {
    let lost = false;
    for (const s of Object.values(this.table(p))) {
      if (s.xp > 0) lost = true;
      s.xp = 0;
    }
    if (lost) this.sim.events.push(p.id, '쌓아 둔 숙련 경험치를 모두 잃었다', 'bad');
  }

  /** 접속자 화면용: 호스트가 보낸 숙련을 그대로 받는다 */
  apply(p: number, data: Record<string, SkillState>): void {
    const t = this.sim.progress.of(p).skills;
    for (const s of SKILLS) t[s.id] = data[s.id] ? { ...data[s.id] } : { lv: 0, xp: 0 };
  }
}
