import { Block } from './blocks';
import type { Chunk } from './chunk';
import { CHUNK_SIZE, SEA_LEVEL } from './constants';
import { fbm2, smoothstep } from './noise';

/** 섬 지형 생성기. 칼럼 높이를 캐시해서 같은 (cx,cz)의 모든 높이 청크가 공유한다. */
export class TerrainGenerator {
  private readonly columns = new Map<string, Int16Array>();

  constructor(readonly seed: number) {}

  height(x: number, z: number): number {
    const mask = fbm2(x * 0.006, z * 0.006, this.seed, 4);
    const island = smoothstep(0.5, 0.68, mask);
    const detail = fbm2(x * 0.035, z * 0.035, this.seed + 7, 3);
    const seabed = SEA_LEVEL - 10 - Math.floor(detail * 4);
    return Math.floor(seabed + island * (24 + detail * 10));
  }

  column(cx: number, cz: number): Int16Array {
    const key = `${cx},${cz}`;
    let col = this.columns.get(key);
    if (!col) {
      col = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          col[lz * CHUNK_SIZE + lx] = this.height(cx * CHUNK_SIZE + lx, cz * CHUNK_SIZE + lz);
        }
      }
      this.columns.set(key, col);
    }
    return col;
  }

  generate(chunk: Chunk): void {
    const col = this.column(chunk.cx, chunk.cz);
    const y0 = chunk.cy * CHUNK_SIZE;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const h = col[lz * CHUNK_SIZE + lx];
        const top = Math.min(h - y0, CHUNK_SIZE - 1);
        const beach = h <= SEA_LEVEL + 1;
        for (let ly = 0; ly <= top; ly++) {
          const y = y0 + ly;
          let id: number;
          if (y === h) id = beach ? Block.Sand : Block.Grass;
          else if (y >= h - 3) id = beach ? Block.Sand : Block.Dirt;
          else id = Block.Stone;
          chunk.set(lx, ly, lz, id);
        }
      }
    }
  }
}

export interface Spawn {
  x: number;
  y: number;
  z: number;
}

/** 원점에서 나선형으로 훑어 섬 내부(주변이 충분히 높은 곳)를 찾는다. */
export function findSpawn(terrain: TerrainGenerator): Spawn {
  const minH = SEA_LEVEL + 4;
  for (let r = 0; r < 4000; r += 8) {
    const steps = r === 0 ? 1 : Math.max(8, Math.floor(r / 2));
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const x = Math.round(Math.cos(a) * r);
      const z = Math.round(Math.sin(a) * r);
      const h = terrain.height(x, z);
      if (
        h >= minH &&
        terrain.height(x + 6, z) >= minH - 2 &&
        terrain.height(x - 6, z) >= minH - 2 &&
        terrain.height(x, z + 6) >= minH - 2 &&
        terrain.height(x, z - 6) >= minH - 2
      ) {
        return { x: x + 0.5, y: h + 1.01, z: z + 0.5 };
      }
    }
  }
  return { x: 0.5, y: SEA_LEVEL + 20, z: 0.5 };
}
