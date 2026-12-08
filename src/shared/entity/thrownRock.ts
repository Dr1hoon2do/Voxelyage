/**
 * ThrownRock — 몬스터가 던지는 바위(뜯어낸 블록, 운석). 포물선으로 날아가 닿으면 터져서 둘레 플레이어에게 피해를 주고 땅을 판다.
 * 저장하지 않는다. 날아가는 것은 호스트가 계산하고 접속자는 그리기만 한다 (색과 크기를 스냅샷으로 받는다).
 */
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { Projectile } from './projectile';
import type { RayTestHit } from '../systems/combat';
import { AttackFx } from './attacks/attackFx';

export class ThrownRock extends Projectile {
  readonly type = 'rock';
  static readonly GRAVITY = 14;
  protected gravity = ThrownRock.GRAVITY;
  protected life = 8;

  constructor(
    id: number,
    shooterEntity: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    readonly damage: number,
    readonly color: number,
    /** 한 변의 길이(m)이자 터지는 반지름의 바탕 */
    readonly size: number,
  ) {
    super(id, 'monster', shooterEntity, 0, 0, x, y, z, vx, vy, vz, '바위');
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), color: this.color, size: this.size };
  }

  static from(s: EntitySnapshot): ThrownRock {
    return new ThrownRock(s.id, 0, s.x, s.y, s.z, 0, 0, 0, 0, typeof s.color === 'number' ? s.color : 0x7a7a80, typeof s.size === 'number' ? s.size : 0.5);
  }

  protected onHit(hit: RayTestHit, ctx: EntityContext): void {
    const sim = ctx.sim;
    if (hit.kind === 'water') {
      sim.effects.push('splash', hit.x, hit.y, hit.z, 0.8);
      return;
    }
    const r = 1.4 + this.size * 1.6;
    AttackFx.shockwave(sim, hit.x, hit.y, hit.z, r, this.damage, '바위', false);
    if (hit.kind === 'block') AttackFx.crater(sim, hit.x, hit.y, hit.z, 1 + this.size, 0.8);
  }
}

defineEntityType('rock', (s) => ThrownRock.from(s));
