/** Cannonball — 대포알: 느리게 포물선을 그리고, 닿은 곳에서 폭발해 블록을 부수고 주변에 피해를 준다. */
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { Projectile } from './projectile';
import type { RayTestHit } from '../systems/combat';

export const CANNON_DAMAGE = 85;
export const CANNON_RADIUS = 2.6;

export class Cannonball extends Projectile {
  readonly type = 'cannonball';
  protected gravity = 14;
  protected life = 9;

  /** 해적선 대포는 종류별로 힘이 다르다 (ships/shipGun.ts) */
  constructor(id: number, team: string, shooterEntity: number, shooterPlayer: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, ignoreShip = 0, private readonly damage = CANNON_DAMAGE, private readonly radius = CANNON_RADIUS) {
    super(id, team, shooterEntity, shooterPlayer, ignoreShip, x, y, z, vx, vy, vz, '포탄');
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 */
  static from(s: EntitySnapshot): Cannonball {
    return new Cannonball(s.id, String(s.team ?? 'player'), 0, 0, s.x, s.y, s.z, 0, 0, 0);
  }

  protected onHit(hit: RayTestHit, ctx: EntityContext): void {
    const sim = ctx.sim;
    if (hit.kind === 'water') {
      sim.effects.push('splash', hit.x, hit.y, hit.z, 2.2);
      return;
    }
    sim.combat.explode(hit.x, hit.y, hit.z, this.radius, this.damage, this.team, this.shooterPlayer);
  }
}

defineEntityType('cannonball', (s) => Cannonball.from(s));
