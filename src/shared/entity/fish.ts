/**
 * Fish — 물고기. 물속을 헤엄치고, 무리(school)를 따라 다니고, 사람이 가까이 오면 달아나고,
 * 낚시찌가 떠 있으면 다가와 문다 (찌 쪽이 lure 로 불러서 FishingBobber 가 입질을 정한다).
 * 저장하지 않고 플레이어 근처에서만 FaunaSystem 이 만들고 치운다. 잡으면 생선이 된다.
 */
import { Block } from '../world/blocks';
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import type { Sim } from '../sim';
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Fish extends LivingEntity {
  readonly type = 'fish';
  /** 무리 번호 (같은 무리는 같은 중심을 따라간다) */
  school: number;
  /** 크기 0.7~1.6: 클수록 많이 나온다 */
  readonly size: number;
  /** 낚시찌가 부르고 있으면 그 찌 엔티티의 id (0 = 없음) */
  lure = 0;
  /** 달아나는 중 남은 시간 */
  private fleeT = 0;
  private heading: number;
  private phase: number;

  constructor(id: number, x: number, y: number, z: number, school: number, seed: number) {
    super(id, x, y, z, 0, 0, '물고기');
    this.school = school;
    this.size = 0.7 + hash2(id, 3, seed) * 0.9;
    this.heading = hash2(id, 4, seed) * Math.PI * 2;
    this.phase = hash2(id, 5, seed) * 6;
    this.width = 0.35 * this.size;
    this.height = 0.3 * this.size;
    this.maxHealth = this.health = 6;
    this.team = 'wild';
    this.persistent = false;
    this.solid = false;
  }

  /** 잡히거나 맞아 죽으면 생선을 남긴다 */
  protected onDeath(sim: Sim): void {
    this.removed = true;
    sim.spawnDrop(Item.RawFish, this.size > 1.2 ? 2 : 1, this.x, Math.min(this.y + 0.4, SEA_LEVEL - 0.3), this.z, 0, 0.6, 0);
  }

  private water(sim: Sim, x: number, y: number, z: number): boolean {
    return sim.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) === Block.Water;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), school: this.school, lure: this.lure };
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 (행동은 호스트가 한다) */
  static from(s: EntitySnapshot, sim: Sim): Fish {
    const f = new Fish(s.id, s.x, s.y, s.z, Number(s.school ?? 0), sim.seed);
    f.yaw = s.yaw;
    f.lure = Number(s.lure ?? 0);
    f.restoreLiving(s);
    return f;
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    this.phase += dt * (3 + this.speed * 4);
    let speed = 0.9 + 0.5 * this.size * 0.4;
    let wantYaw = this.heading;
    let wantY = this.y;

    // 무리의 중심으로 모인다
    const c = sim.fauna.schoolCenter(this.school);
    if (c) {
      const dx = c.x - this.x, dz = c.z - this.z, d = Math.hypot(dx, dz);
      if (d > 2.5) wantYaw = Math.atan2(-dx, -dz);
      else wantYaw = this.heading + Math.sin(this.phase * 0.2) * 0.04 * 0 + (hash2(this.id, Math.floor(sim.time * 0.3), sim.seed) - 0.5) * 2.2;
      wantY = c.y + Math.sin(this.phase * 0.15) * 0.8;
    }
    // 사람이 가까이 오면 달아난다
    let near: { x: number; y: number; z: number; d: number } | null = null;
    for (const p of sim.players) {
      const d = Math.hypot(p.x - this.x, p.y + 0.9 - this.y, p.z - this.z);
      if (d < 4.5 && (!near || d < near.d)) near = { x: p.x, y: p.y + 0.9, z: p.z, d };
    }
    if (near) this.fleeT = 1.6;
    if (this.fleeT > 0) {
      this.fleeT -= dt;
      if (near) {
        wantYaw = Math.atan2(near.x - this.x, near.z - this.z); // 반대쪽으로
        wantY = this.y - 0.8;
      }
      speed = 3.2;
    }
    // 찌에 다가간다 (입질은 찌가 판정한다)
    if (this.lure) {
      const b = sim.entities.get(this.lure);
      if (b && !b.removed) {
        const dx = b.x - this.x, dz = b.z - this.z, dy = SEA_LEVEL - 0.7 - this.y;
        if (Math.hypot(dx, dz) > 0.3) wantYaw = Math.atan2(-dx, -dz);
        wantY = this.y + Math.max(-0.5, Math.min(0.5, dy));
        speed = Math.min(2.2, 0.8 + Math.hypot(dx, dz) * 0.5);
      } else this.lure = 0;
    }

    // 방향을 부드럽게 돌려 헤엄친다. 앞이 물이 아니면 돌아선다
    this.heading = wrap(this.heading + Math.max(-2.2 * dt, Math.min(2.2 * dt, wrap(wantYaw - this.heading))));
    const vy = Math.max(-0.6, Math.min(0.6, (wantY - this.y) * 1.2));
    const nx = this.x - Math.sin(this.heading) * speed * dt, nz = this.z - Math.cos(this.heading) * speed * dt, ny = this.y + vy * dt;
    if (this.water(sim, nx, ny, nz) && this.water(sim, nx, ny + 0.4, nz) && ny < SEA_LEVEL - 0.9) {
      this.x = nx;
      this.y = ny;
      this.z = nz;
      this.speed = speed;
    } else {
      this.heading = wrap(this.heading + Math.PI * (0.6 + hash2(this.id, Math.floor(sim.time), sim.seed) * 0.8));
      this.speed = 0.3;
    }
    this.yaw = this.heading;
    this.vx = -Math.sin(this.heading) * speed;
    this.vz = -Math.cos(this.heading) * speed;
  }
}

defineEntityType('fish', (s, sim) => Fish.from(s, sim));
