/**
 * Seagull — 갈매기. 바다 위를 한가롭게 날아다니고, 사람이 가까이 오면 높이 날아 달아난다.
 * 저장하지 않고 FaunaSystem 이 플레이어 근처에서만 만든다.
 */
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import type { Sim } from '../sim';
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Seagull extends LivingEntity {
  readonly type = 'seagull';
  private tx: number;
  private ty: number;
  private tz: number;
  private legT = 0;

  constructor(id: number, x: number, y: number, z: number) {
    super(id, x, y, z, 0, 0, '갈매기');
    this.tx = x;
    this.ty = y;
    this.tz = z;
    this.width = 0.5;
    this.height = 0.4;
    this.maxHealth = this.health = 5;
    this.team = 'wild';
    this.persistent = false;
    this.solid = false;
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 */
  static from(s: EntitySnapshot, _sim: Sim): Seagull {
    const g = new Seagull(s.id, s.x, s.y, s.z);
    g.yaw = s.yaw;
    g.restoreLiving(s);
    return g;
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    // 새 목적지: 가까이 날거나(40m 안) 높이 오른다
    this.legT -= dt;
    if (this.legT <= 0) {
      const n = Math.floor(sim.time) + this.id * 7;
      const a = hash2(n, this.id, sim.seed) * Math.PI * 2;
      const r = 20 + hash2(n, this.id + 1, sim.seed) * 50;
      this.tx = this.x + Math.cos(a) * r;
      this.tz = this.z + Math.sin(a) * r;
      this.ty = SEA_LEVEL + 7 + hash2(n, this.id + 2, sim.seed) * 14;
      this.legT = 6 + hash2(n, this.id + 3, sim.seed) * 6;
    }
    // 사람이 가까이 오면 달아난다
    for (const p of sim.players) {
      const d = Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z);
      if (d < 7) {
        this.tx = this.x + (this.x - p.x) * 6;
        this.tz = this.z + (this.z - p.z) * 6;
        this.ty = this.y + 14;
        this.legT = 4;
      }
    }
    const dx = this.tx - this.x, dz = this.tz - this.z, dy = this.ty - this.y;
    const want = Math.atan2(-dx, -dz);
    this.yaw = wrap(this.yaw + Math.max(-1.6 * dt, Math.min(1.6 * dt, wrap(want - this.yaw))));
    const speed = 6.5;
    this.x -= Math.sin(this.yaw) * speed * dt;
    this.z -= Math.cos(this.yaw) * speed * dt;
    this.y += Math.max(-2.5, Math.min(2.5, dy * 0.6)) * dt;
    this.speed = speed;
    this.vx = -Math.sin(this.yaw) * speed;
    this.vz = -Math.cos(this.yaw) * speed;
  }
}

defineEntityType('seagull', (s, sim) => Seagull.from(s, sim));
