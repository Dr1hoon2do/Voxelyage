/** Bullet — 권총 탄환: 빠르고 거의 직진하며, 맞은 생명체에 피해를 준다. */
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { Projectile } from './projectile';
import type { RayTestHit } from '../systems/combat';

export class Bullet extends Projectile {
  readonly type = 'bullet';
  protected gravity = 4;
  protected life = 2.5;

  constructor(
    id: number,
    team: string,
    shooterEntity: number,
    shooterPlayer: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    readonly damage: number,
    ignoreShip = 0,
  ) {
    super(id, team, shooterEntity, shooterPlayer, ignoreShip, x, y, z, vx, vy, vz, '탄환');
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 (날아가는 것은 호스트가 계산한다) */
  static from(s: EntitySnapshot): Bullet {
    return new Bullet(s.id, String(s.team ?? 'player'), 0, 0, s.x, s.y, s.z, 0, 0, 0, 0);
  }

  protected onHit(hit: RayTestHit, ctx: EntityContext): void {
    const sim = ctx.sim;
    if (hit.kind === 'entity') hit.entity.takeDamage(this.damage, sim, this.team, this.shooterPlayer);
    else if (hit.kind === 'player') sim.vitals.damage(hit.player, this.damage, '총상');
    if (hit.kind === 'water') sim.effects.push('splash', hit.x, hit.y, hit.z, 0.6);
    else sim.effects.push('hit', hit.x, hit.y, hit.z, 1);
  }
}

defineEntityType('bullet', (s) => Bullet.from(s));
