import type { EntityContext } from '../entity';
import { ConeAttack } from './coneAttack';

/** 휘두르기: 넓게 쓸어 친다 (맞으면 타격 효과) */
export class SwingAttack extends ConeAttack {
  protected readonly push = 7;
  protected get arc(): number {
    return this.def.radius ?? 100;
  }

  protected override onHit(ctx: EntityContext, hit: boolean): void {
    if (hit) ctx.sim.effects.push('hit', this.m.x - Math.sin(this.m.yaw) * 1.5, this.m.y + 1, this.m.z - Math.cos(this.m.yaw) * 1.5, 1);
  }
}
