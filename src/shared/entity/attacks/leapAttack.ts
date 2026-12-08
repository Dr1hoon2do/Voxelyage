import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 도약: 목표 지점까지 공중에 떠 있는 시간(약 0.8초)에 맞춰 날아가 착지한다. 큰 놈은 착지가 충격파 */
export class LeapAttack extends MonsterAttack {
  private vx = 0;
  private vz = 0;

  fire(_ctx: EntityContext, target: Target | null): void {
    const m = this.m;
    const dx = target ? target.p.x - m.x : -Math.sin(m.yaw) * 3, dz = target ? target.p.z - m.z : -Math.cos(m.yaw) * 3;
    const l = Math.hypot(dx, dz) || 1, dist = Math.min(l, this.def.max + 1);
    this.vx = (dx / l) * (dist / 0.8);
    this.vz = (dz / l) * (dist / 0.8);
    m.y += 0.15;
    m.vy = 7.2;
  }

  protected override tick(dt: number, ctx: EntityContext, target: Target | null): boolean {
    const m = this.m, sim = ctx.sim;
    m.vx = this.vx;
    m.vz = this.vz;
    ctx.body.step(m, dt, this.vx, this.vz);
    m.speed = Math.hypot(this.vx, this.vz);
    const landed = this.t > 0.25 && m.vy === 0;
    if (!landed && this.t <= this.def.act + 1) return false;
    m.vx = m.vz = 0;
    const R = this.def.radius ?? 1.5;
    if (R >= 3) AttackFx.shockwave(sim, m.x, m.y, m.z, R, this.dmg, m.def.name, true, this.spare);
    else if (target && Math.hypot(target.p.x - m.x, target.p.z - m.z) < R + 0.6 && Math.abs(target.p.y - m.y) < 2.5) AttackFx.hurtPlayer(sim, target.p, this.dmg, m.def.name, target.p.x - m.x, target.p.z - m.z, 4, 3);
    else sim.effects.push('smoke', m.x, m.y + 0.2, m.z, 0.6);
    return true;
  }
}
