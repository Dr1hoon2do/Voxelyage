import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { ThrowAttack } from './throwAttack';

/** 블록 뜯어 던지기: 발치의 자연 블록을 뜯어 그 색의 바위로 던진다 */
export class RipAttack extends ThrowAttack {
  protected override rockColor(ctx: EntityContext): number {
    return AttackFx.ripBlock(this.m, ctx.sim);
  }
}
