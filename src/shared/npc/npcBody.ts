/**
 * NpcBody — NPC 의 몸: 중력, 바닥 따라 걷기, 벽·물 피하기, 한 칸 계단 오르기.
 * 플레이어처럼 강체를 쓰지 않고 복셀 월드를 직접 훑는 가벼운 이동이다 (NPC 가 많아도 싸다).
 * 배 위의 NPC 는 아직 움직이지 않는다 (배 로컬 좌표는 정지 상태로 둔다).
 */
import { Block, BLOCK_SOLID } from '../world/blocks';
import type { World } from '../world/world';
import type { Npc } from './npc';

const RADIUS = 0.3;
const HEIGHT = 1.8;
const GRAVITY = 18;
const STEP = 1.05;
const ACCEL = 9;
const MAX_FALL_SCAN = 8;

export class NpcBody {
  constructor(private readonly world: World) {}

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
  private floorTop(x: number, z: number, y: number, up: number): number | null {
    let best: number | null = null;
    for (const [dx, dz] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]] as const) {
      const t = this.columnTop(x + dx, z + dz, y, up);
      if (t !== null && (best === null || t > best)) best = t;
    }
    return best;
  }

  /** 이 자리에 몸이 들어가나 (네 귀퉁이와 머리 높이) */
  private fits(x: number, y: number, z: number): boolean {
    for (const [dx, dz] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]] as const)
      for (const h of [0.1, 0.9, HEIGHT - 0.05]) if (this.solid(x + dx, y + h, z + dz)) return false;
    return true;
  }

  /** 물가: 발 밑이나 발 높이가 물이면 걸어 들어가지 않는다 */
  private wet(x: number, y: number, z: number): boolean {
    return this.world.getBlock(Math.floor(x), Math.floor(y - 0.2), Math.floor(z)) === Block.Water || this.world.getBlock(Math.floor(x), Math.floor(y + 0.2), Math.floor(z)) === Block.Water;
  }

  /** wantVx/wantVz(m/s)로 가려고 dt 만큼 움직인다. 실제 속도는 npc.vx/vz 에 남는다 */
  step(n: Npc, dt: number, wantVx: number, wantVz: number): void {
    if (n.ship) return;
    // 불러오지 않은 곳(바닥이 없다)에서는 그 자리에 서 있는다
    const base = this.floorTop(n.x, n.z, n.y, 1);
    if (base === null) {
      n.vx = n.vz = n.vy = 0;
      return;
    }
    const k = Math.min(1, ACCEL * dt);
    n.vx += (wantVx - n.vx) * k;
    n.vz += (wantVz - n.vz) * k;
    // 한 축씩 움직여 벽을 따라 미끄러진다
    for (const axis of ['x', 'z'] as const) {
      const d = (axis === 'x' ? n.vx : n.vz) * dt;
      if (d === 0) continue;
      const nx = axis === 'x' ? n.x + d : n.x, nz = axis === 'z' ? n.z + d : n.z;
      if (this.tryStand(n, nx, nz)) continue;
      if (axis === 'x') n.vx = 0;
      else n.vz = 0;
    }
    // 중력
    const g = this.floorTop(n.x, n.z, n.y, 0.01);
    if (g !== null && n.y - g <= 0.02) {
      n.y = g;
      n.vy = 0;
    } else {
      n.vy -= GRAVITY * dt;
      n.y += n.vy * dt;
      if (g !== null && n.y <= g) {
        n.y = g;
        n.vy = 0;
      }
    }
    n.speed = Math.hypot(n.vx, n.vz);
  }

  /** (nx,nz) 로 옮겨 설 수 있으면 옮기고 true. 한 칸 이하의 턱은 오른다 */
  private tryStand(n: Npc, nx: number, nz: number): boolean {
    if (this.wet(nx, n.y, nz)) return false;
    if (this.fits(nx, n.y, nz)) {
      n.x = nx;
      n.z = nz;
      return true;
    }
    if (this.fits(nx, n.y + STEP, nz) && !this.wet(nx, n.y + STEP, nz)) {
      const top = this.floorTop(nx, nz, n.y + STEP, 0);
      if (top !== null && top - n.y <= STEP && this.fits(nx, top, nz)) {
        n.x = nx;
        n.z = nz;
        n.y = top;
        return true;
      }
    }
    return false;
  }
}
