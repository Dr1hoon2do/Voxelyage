import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 내려찍기: 둘레에 충격파, 땅이 패인다 */
export class SlamAttack extends MonsterAttack {
  fire(ctx: EntityContext, _target: Target | null): void {
    AttackFx.shockwave(ctx.sim, this.m.x, this.m.y, this.m.z, this.def.radius ?? 4, this.dmg, this.m.def.name, true, this.spare);
  }
}
