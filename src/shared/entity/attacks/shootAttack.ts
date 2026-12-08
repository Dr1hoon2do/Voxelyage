import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 사격: 탄을 쏜다 (n 발, 폭 spread). 한 발짜리와 부채꼴이 이 클래스를 같이 쓴다 */
export class ShootAttack extends MonsterAttack {
  protected get count(): number {
    return 1;
  }
  protected get spread(): number {
    return 0;
  }

  fire(ctx: EntityContext, target: Target | null): void {
    if (target) AttackFx.fanShot(this.m, ctx.sim, target.p, this.count, this.spread, this.dmg);
  }
}
