/**
 * EntityBody — 걷는 엔티티의 몸: 중력, 바닥 따라 걷기, 벽·물 피하기, 한 칸 계단 오르기.
 * 플레이어처럼 강체를 쓰지 않고 복셀 월드를 직접 훑는 가벼운 이동이다 (엔티티가 많아도 싸다).
 * 몸 크기는 엔티티의 width/height 를 쓴다. 배 위의 엔티티는 아직 움직이지 않는다 (배 로컬 좌표는 정지 상태로 둔다).
 */
import { Block, BLOCK_SOLID } from '../world/blocks';
import type { World } from '../world/world';
import type { Entity } from './entity';

const GRAVITY = 18;
const STEP = 1.05;
const ACCEL = 9;
const MAX_FALL_SCAN = 8;

const PLAYER_RADIUS = 0.3;

export class EntityBody {
  /** 걸어서 지나갈 수 없는 것들(플레이어): 서로 겹치도록 걸어 들어가지 않는다 */
  obstacles: readonly { x: number; y: number; z: number }[] = [];

  constructor(private readonly world: World) {}

  /** (nx,nz) 로 옮기면 플레이어와 더 겹치게 되나 */
  private blockedByPlayer(e: Entity, nx: number, nz: number): boolean {
    const need = e.width / 2 + PLAYER_RADIUS;
    for (const p of this.obstacles) {
      if (p.y > e.y + e.height || p.y + 1.8 < e.y) continue;
      const now = Math.hypot(p.x - e.x, p.z - e.z), next = Math.hypot(p.x - nx, p.z - nz);
      if (next < need && next < now) return true;
    }
    return false;
  }

  private solid(x: number, y: number, z: number): boolean {
    return BLOCK_SOLID[this.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))] === 1;
  }

  /** 한 기둥에서 y+up 아래로 내려가며 처음 만나는 단단한 칸의 윗면. 없으면 null */
  private columnTop(x: number, z: number, y: number, up: number): number | null {
    const top = Math.floor(y + up);
    for (let c = top; c >= top - MAX_FALL_SCAN - Math.ceil(up); c--) if (this.solid(x, c, z)) return c + 1;
    return null;
  }

  /** 발바닥(네 귀퉁이) 아래의 가장 높은 바닥. 없으면 null */
  private floorTop(e: Entity, x: number, z: number, y: number, up: number): number | null {
    const r = e.width / 2;
    let best: number | null = null;
    for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r]] as const) {
      const t = this.columnTop(x + dx, z + dz, y, up);
      if (t !== null && (best === null || t > best)) best = t;
    }
    return best;
  }

  /** 이 자리에 몸이 들어가나 (네 귀퉁이와 머리 높이) */
  private fits(e: Entity, x: number, y: number, z: number): boolean {
    const r = e.width / 2;
    for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r]] as const)
      for (const h of [0.1, e.height / 2, e.height - 0.05]) if (this.solid(x + dx, y + h, z + dz)) return false;
    return true;
  }

  /** 물가: 발 밑이나 발 높이가 물이면 걸어 들어가지 않는다 */
  private wet(x: number, y: number, z: number): boolean {
    return this.world.getBlock(Math.floor(x), Math.floor(y - 0.2), Math.floor(z)) === Block.Water || this.world.getBlock(Math.floor(x), Math.floor(y + 0.2), Math.floor(z)) === Block.Water;
  }

  /** wantVx/wantVz(m/s)로 가려고 dt 만큼 움직인다. 실제 속도는 e.vx/vz 에 남는다 */
  step(e: Entity, dt: number, wantVx: number, wantVz: number): void {
    if (e.ship) return;
    // 불러오지 않은 곳(바닥이 없다)에서는 그 자리에 서 있는다
    if (this.floorTop(e, e.x, e.z, e.y, 1) === null) {
      e.vx = e.vz = e.vy = 0;
      return;
    }
    const k = Math.min(1, ACCEL * dt);
    e.vx += (wantVx - e.vx) * k;
    e.vz += (wantVz - e.vz) * k;
    // 한 축씩 움직여 벽을 따라 미끄러진다
    for (const axis of ['x', 'z'] as const) {
      const d = (axis === 'x' ? e.vx : e.vz) * dt;
      if (d === 0) continue;
      if (this.tryStand(e, axis === 'x' ? e.x + d : e.x, axis === 'z' ? e.z + d : e.z)) continue;
      if (axis === 'x') e.vx = 0;
      else e.vz = 0;
    }
    // 중력
    const g = this.floorTop(e, e.x, e.z, e.y, 0.01);
    if (g !== null && e.y - g <= 0.02) {
      e.y = g;
      e.vy = 0;
    } else {
      e.vy -= GRAVITY * dt;
      e.y += e.vy * dt;
      if (g !== null && e.y <= g) {
        e.y = g;
        e.vy = 0;
      }
    }
    e.speed = Math.hypot(e.vx, e.vz);
  }

  /** (nx,nz) 로 옮겨 설 수 있으면 옮기고 true. 한 칸 이하의 턱은 오른다 */
  private tryStand(e: Entity, nx: number, nz: number): boolean {
    if (this.wet(nx, e.y, nz) || this.blockedByPlayer(e, nx, nz)) return false;
    if (this.fits(e, nx, e.y, nz)) {
      e.x = nx;
      e.z = nz;
      return true;
    }
    if (this.fits(e, nx, e.y + STEP, nz) && !this.wet(nx, e.y + STEP, nz)) {
      const top = this.floorTop(e, nx, nz, e.y + STEP, 0);
      if (top !== null && top - e.y <= STEP && this.fits(e, nx, top, nz)) {
        e.x = nx;
        e.z = nz;
        e.y = top;
        return true;
      }
    }
    return false;
  }
}
