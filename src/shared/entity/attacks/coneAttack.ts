import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 앞 부채꼴을 치는 근접 공격의 공통 동작 (arc: 부채꼴 폭 도, push: 밀어내는 힘) */
export abstract class ConeAttack extends MonsterAttack {
  protected abstract readonly arc: number;
  protected abstract readonly push: number;

  fire(ctx: EntityContext, _target: Target | null): void {
    this.onHit(ctx, AttackFx.strikeCone(this.m, ctx.sim, this.def.max, this.arc, this.dmg, this.push));
  }

  protected onHit(_ctx: EntityContext, _hit: boolean): void {}
}
