import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 돌진: 준비에서 모은 힘으로 정한 방향으로 달려 들이받는다. 벽에 막히면 쿵 부딪히고 어지러워한다 */
export class ChargeAttack extends MonsterAttack {
  private yaw = 0;
  private dazed = false;

  override get turnRate(): number {
    return 8;
  }
  override get recoverScale(): number {
    return this.dazed ? 2 : 1;
  }

  fire(): void {
    this.yaw = this.m.yaw;
  }

  protected override tick(dt: number, ctx: EntityContext, _target: Target | null): boolean {
    const m = this.m, sim = ctx.sim;
    m.yaw = this.yaw;
    const sp = m.def.speed * 3.4;
    m.speed = sp;
    ctx.body.step(m, dt, -Math.sin(this.yaw) * sp, -Math.cos(this.yaw) * sp);
    for (const p of sim.players) {
      if (p.dead || Math.hypot(p.x - m.x, p.z - m.z) > m.def.width / 2 + 0.9 || Math.abs(p.y - m.y) > m.def.height + 1) continue;
      AttackFx.hurtPlayer(sim, p, this.dmg, m.def.name, -Math.sin(this.yaw), -Math.cos(this.yaw), 9, 4);
      return true;
    }
    if (this.t > 0.3 && Math.hypot(m.vx, m.vz) < sp * 0.35) {
      this.dazed = true;
      sim.effects.push('explosion', m.x - Math.sin(this.yaw), m.y + 0.8, m.z - Math.cos(this.yaw), 1.5);
      return true;
    }
    return this.t >= this.def.act;
  }
}
