import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 운석: 목표 둘레 하늘에서 바위를 떨어뜨린다 */
export class MeteorAttack extends MonsterAttack {
  fire(ctx: EntityContext, target: Target | null): void {
    if (target) AttackFx.meteors(this.m, ctx.sim, target.p, this.def.n ?? 3, this.dmg);
  }
}
