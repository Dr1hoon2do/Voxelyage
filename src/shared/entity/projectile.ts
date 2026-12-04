/**
 * Projectile — 날아가는 것(총알, 포탄)의 기본 엔티티. 저장하지 않고 몸도 없다 (플레이어를 밀지 않는다).
 * 한 틱을 잘게 나눠 전진하면서 지난 선분을 CombatSystem.rayTest 로 검사해 처음 맞는 것에 onHit 를 부른다.
 * 하위 클래스는 속도·중력·수명과 맞았을 때 일을 정한다.
 */
import { Entity, type EntityContext, type EntitySnapshot } from './entity';
import type { RayTestHit } from '../systems/combat';

export abstract class Projectile extends Entity {
  /** 쏜 편 (같은 편은 맞지 않는다)과 쏜 주체 (엔티티 id 또는 플레이어 id) */
  constructor(
    id: number,
    readonly team: string,
    readonly shooterEntity: number,
    readonly shooterPlayer: number,
    /** 쏜 배: 쏘고 나서 잠깐은 이 배에 맞지 않는다 */
    readonly ignoreShip: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    name: string,
  ) {
    super(id, x, y, z, 0, 0, name);
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    this.persistent = false;
    this.solid = false;
    this.pickable = false;
    this.width = 0.1;
    this.height = 0.1;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), team: this.team };
  }

  /** 중력 (m/s²)과 수명 (초) */
  protected abstract gravity: number;
  protected abstract life: number;
  protected age = 0;

  update(dt: number, ctx: EntityContext): void {
    this.age += dt;
    if (this.age > this.life) {
      this.removed = true;
      return;
    }
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vy, this.vz) * dt) / 1.5)); // 한 걸음이 1.5m 를 넘지 않게
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.vy -= this.gravity * h;
      const nx = this.x + this.vx * h, ny = this.y + this.vy * h, nz = this.z + this.vz * h;
      const len = Math.hypot(nx - this.x, ny - this.y, nz - this.z);
      const hit = len > 1e-6 ? ctx.sim.combat.rayTest(this.x, this.y, this.z, (nx - this.x) / len, (ny - this.y) / len, (nz - this.z) / len, len, { team: this.team, ignoreEntity: this.shooterEntity, ignorePlayer: this.shooterPlayer, ignoreShip: this.age < 0.35 ? this.ignoreShip : 0 }) : null;
      if (hit) {
        this.x = hit.x;
        this.y = hit.y;
        this.z = hit.z;
        this.onHit(hit, ctx);
        this.removed = true;
        return;
      }
      this.x = nx;
      this.y = ny;
      this.z = nz;
    }
    this.yaw = Math.atan2(-this.vx, -this.vz);
  }

  protected abstract onHit(hit: RayTestHit, ctx: EntityContext): void;
}
