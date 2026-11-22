/** Cannonball — 대포알: 느리게 포물선을 그리고, 닿은 곳에서 폭발해 블록을 부수고 주변에 피해를 준다. */
import type { EntityContext } from './entity';
import { Projectile } from './projectile';
import type { RayTestHit } from '../systems/combat';

export const CANNON_DAMAGE = 85;
export const CANNON_RADIUS = 2.6;

export class Cannonball extends Projectile {
  readonly type = 'cannonball';
  protected gravity = 14;
  protected life = 9;

  constructor(id: number, team: string, shooterEntity: number, shooterPlayer: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, ignoreShip = 0) {
    super(id, team, shooterEntity, shooterPlayer, ignoreShip, x, y, z, vx, vy, vz, '포탄');
  }

  protected onHit(hit: RayTestHit, ctx: EntityContext): void {
    const sim = ctx.sim;
    if (hit.kind === 'water') {
      sim.effects.push('splash', hit.x, hit.y, hit.z, 2.2);
      return;
    }
    sim.combat.explode(hit.x, hit.y, hit.z, CANNON_RADIUS, CANNON_DAMAGE, this.team, this.shooterPlayer);
  }
}
