/**
 * DeckNav — 배 위(선박 로컬 좌표)에서 걸을 수 있는 칸을 찾고 길을 잡는다 (선원 이동용).
 * 걸을 수 있는 칸: 발 칸과 머리 칸이 비어 있고(돛·노 같은 엔티티 블록은 걸리지 않는다) 발밑이 단단하다.
 * 길찾기는 칸 단위 너비 우선 탐색이고, 한 칸 높이 오르내림은 허용한다.
 */
import { BLOCK_ENTITY, BLOCK_SOLID } from '../world/blocks';
import { BLOCK_FULL } from '../world/blockmodels';
import type { Ship } from './ship';

export type Cell = [number, number, number];

const MAX_NODES = 6000;

export class DeckNav {
  constructor(private readonly ship: Ship) {}

  private solid(x: number, y: number, z: number): boolean {
    const b = this.ship.body.getBlock(x, y, z);
    return BLOCK_SOLID[b] === 1 && !BLOCK_ENTITY[b];
  }

  /** 발 디딜 수 있는 바닥인가: 꽉 찬 블록만 (조타륜·닻 같은 모양 블록 위에는 서지 않는다) */
  private floor(x: number, y: number, z: number): boolean {
    const b = this.ship.body.getBlock(x, y, z);
    return BLOCK_FULL[b] === 1 && !BLOCK_ENTITY[b];
  }

  /** (x,y,z) 칸이 서 있을 수 있는 칸(발 칸)인가 */
  walkable(x: number, y: number, z: number): boolean {
    return !this.solid(x, y, z) && !this.solid(x, y + 1, z) && this.floor(x, y - 1, z);
  }

  /** 목표 근처(반지름 radius 칸)에서 가장 가까운 설 수 있는 칸. 없으면 null */
  nearestWalkable(x: number, y: number, z: number, radius = 3): Cell | null {
    let best: Cell | null = null;
    let bd = Infinity;
    for (let dy = -2; dy <= 2; dy++)
      for (let dz = -radius; dz <= radius; dz++)
        for (let dx = -radius; dx <= radius; dx++) {
          const cx = Math.floor(x) + dx, cy = Math.floor(y) + dy, cz = Math.floor(z) + dz;
          if (!this.walkable(cx, cy, cz)) continue;
          const d = (cx + 0.5 - x) ** 2 + (cy - y) ** 2 * 2 + (cz + 0.5 - z) ** 2;
          if (d < bd) {
            bd = d;
            best = [cx, cy, cz];
          }
        }
    return best;
  }

  /** 배 전체에서 (x,y,z)에 가장 가까운 설 수 있는 칸 (먼 목표를 향해 갑판 끝으로 갈 때) */
  closestWalkable(x: number, y: number, z: number): Cell | null {
    const s = this.ship;
    let best: Cell | null = null;
    let bd = Infinity;
    for (let cy = s.minY - 1; cy <= s.maxY + 1; cy++)
      for (let cz = s.minZ - 1; cz <= s.maxZ + 1; cz++)
        for (let cx = s.minX - 1; cx <= s.maxX + 1; cx++) {
          if (!this.walkable(cx, cy, cz)) continue;
          const d = (cx + 0.5 - x) ** 2 + (cy - y) ** 2 * 4 + (cz + 0.5 - z) ** 2;
          if (d < bd) {
            bd = d;
            best = [cx, cy, cz];
          }
        }
    return best;
  }

  /** from 칸에서 to 칸까지의 길 (칸 목록, from 은 빼고 to 를 포함). 못 가면 null, 이미 같은 칸이면 [] */
  path(from: Cell, to: Cell): Cell[] | null {
    if (from[0] === to[0] && from[1] === to[1] && from[2] === to[2]) return [];
    const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
    const prev = new Map<string, Cell | null>();
    prev.set(key(...from), null);
    let frontier: Cell[] = [from];
    let nodes = 0;
    while (frontier.length && nodes < MAX_NODES) {
      const next: Cell[] = [];
      for (const [x, y, z] of frontier) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          for (const dy of [0, 1, -1]) {
            const nx = x + dx, ny = y + dy, nz = z + dz;
            if (!this.walkable(nx, ny, nz)) continue;
            if (dy === 1 && this.solid(x, y + 2, z)) continue; // 오를 머리 위 공간
            if (dy === -1 && this.solid(nx, ny + 2, nz)) continue;
            const k = key(nx, ny, nz);
            if (prev.has(k)) continue;
            prev.set(k, [x, y, z]);
            nodes++;
            if (nx === to[0] && ny === to[1] && nz === to[2]) {
              const out: Cell[] = [];
              let cur: Cell | null = [nx, ny, nz];
              while (cur && !(cur[0] === from[0] && cur[1] === from[1] && cur[2] === from[2])) {
                out.push(cur);
                cur = prev.get(key(...cur)) ?? null;
              }
              return out.reverse();
            }
            next.push([nx, ny, nz]);
            break; // 같은 방향에서는 가장 낮은 단차 하나만
          }
        }
      }
      frontier = next;
    }
    return null;
  }
}
