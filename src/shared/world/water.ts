/**
 * 복셀 물.
 *  - waterSurface: 어떤 지점 기준의 수면 높이 (부력·수영 판정)
 *  - WaterFill: 마인크래프트처럼 수면 아래로 파낸 구멍에 물이 차오른다 (수면 높이까지만)
 */
import { Block } from './blocks';
import { SEA_Y, WATER_TOP } from '../core/constants';
import type { World } from './world';

/**
 * (x, y, z) 를 중심으로 한 1칸짜리 부피의 수면 높이를 돌려준다. 물이 없으면 -Infinity.
 * 부피의 위쪽 칸부터 아래로 훑어 가장 위 물 블록을 찾고, 그 위가 물이 아니면 그 블록 안 WATER_TOP 높이가 수면이다.
 */
export function waterSurface(world: World, x: number, y: number, z: number): number {
  const bx = Math.floor(x), bz = Math.floor(z);
  const top = Math.floor(y + 0.5);
  const bottom = Math.floor(y - 0.5) - 1;
  for (let yy = top; yy >= bottom; yy--) {
    if (world.getBlock(bx, yy, bz) !== Block.Water) continue;
    let t = yy;
    let guard = 0;
    while (world.getBlock(bx, t + 1, bz) === Block.Water) {
      t++;
      if (++guard > 4) return t + 1; // 충분히 깊다
    }
    return t + WATER_TOP;
  }
  return -Infinity;
}

export class WaterFill {
  private queue: number[] = [];
  private head = 0;

  constructor(private readonly world: World) {}

  /** 블록이 사라진 칸. 수면 아래이고 이웃에 물이 있으면 물이 찬다 */
  schedule(x: number, y: number, z: number): void {
    if (y > SEA_Y) return;
    if (this.queue.length - this.head > 200000) return;
    this.queue.push(x, y, z);
  }

  get pending(): number {
    return (this.queue.length - this.head) / 3;
  }

  step(max: number): number {
    const w = this.world;
    let filled = 0;
    let n = 0;
    while (this.head < this.queue.length && n < max) {
      const x = this.queue[this.head++], y = this.queue[this.head++], z = this.queue[this.head++];
      n++;
      if (w.getBlock(x, y, z) !== Block.Air) continue;
      if (!(
        w.getBlock(x + 1, y, z) === Block.Water ||
        w.getBlock(x - 1, y, z) === Block.Water ||
        w.getBlock(x, y + 1, z) === Block.Water ||
        w.getBlock(x, y, z + 1) === Block.Water ||
        w.getBlock(x, y, z - 1) === Block.Water
      )) continue;
      if (!w.setBlock(x, y, z, Block.Water)) continue;
      filled++;
      // 이웃의 빈 칸도 차례로 검사
      this.schedule(x + 1, y, z);
      this.schedule(x - 1, y, z);
      this.schedule(x, y - 1, z);
      this.schedule(x, y, z + 1);
      this.schedule(x, y, z - 1);
    }
    if (this.head > 4096 && this.head * 2 > this.queue.length) {
      this.queue = this.queue.slice(this.head);
      this.head = 0;
    }
    return filled;
  }
}
