import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 순간이동: 플레이어 뒤로 나타난다 */
export class BlinkAttack extends MonsterAttack {
  fire(ctx: EntityContext, target: Target | null): void {
    if (target) AttackFx.blink(this.m, ctx.sim, target.p);
  }
}
