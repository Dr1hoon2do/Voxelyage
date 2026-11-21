import { BLOCK_LINEAR, BLOCK_SOLID } from './blocks';
import type { Chunk } from './chunk';
import { CHUNK_SIZE as N } from './constants';
import { hash3 } from './noise';
import type { World } from './world';

export interface MeshData {
  positions: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

// 이웃 1칸씩을 포함한 (N+2)^3 패딩 배열로 복사해 두고 면/AO 판정을 한다.
const P = N + 2;
const STRIDE = [1, P * P, P]; // x, y, z 축 스트라이드
const ORDER_POS = [0, 0, 1, 0, 1, 1, 0, 1]; // 법선이 +축일 때 CCW
const ORDER_NEG = [0, 0, 0, 1, 1, 1, 1, 0]; // 법선이 -축일 때 CCW
const AO_TABLE = [0.5, 0.7, 0.85, 1.0];
const AXIS_SHADE = [
  [0.82, 0.82], // X: [-, +]
  [0.5, 1.0], // Y
  [0.9, 0.9], // Z
];

/**
 * 컬링 + 정점 AO 메싱. DOM/Three.js 의존이 없어 Web Worker나 서버에서도 돌릴 수 있다.
 * (TODO: 그리디 메싱, Worker 이전)
 */
export function meshChunk(world: World, chunk: Chunk): MeshData {
  const pad = new Uint8Array(P * P * P);

  const nb: (Chunk | undefined)[] = new Array(27);
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        nb[(dy + 1) * 9 + (dz + 1) * 3 + (dx + 1)] =
          dx === 0 && dy === 0 && dz === 0 ? chunk : world.getChunk(chunk.cx + dx, chunk.cy + dy, chunk.cz + dz);
      }

  for (let y = -1; y <= N; y++) {
    const yo = y < 0 ? 0 : y >= N ? 2 : 1;
    const ly = y < 0 ? N - 1 : y >= N ? 0 : y;
    for (let z = -1; z <= N; z++) {
      const zo = z < 0 ? 0 : z >= N ? 2 : 1;
      const lz = z < 0 ? N - 1 : z >= N ? 0 : z;
      for (let x = -1; x <= N; x++) {
        const xo = x < 0 ? 0 : x >= N ? 2 : 1;
        const c = nb[yo * 9 + zo * 3 + xo];
        if (!c || c.solidCount === 0) continue;
        const lx = x < 0 ? N - 1 : x >= N ? 0 : x;
        pad[(y + 1) * STRIDE[1] + (z + 1) * STRIDE[2] + (x + 1)] = c.blocks[(ly * N + lz) * N + lx];
      }
    }
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const base = [0, 0, 0];
  const pos = [0, 0, 0];
  const ao = [0, 0, 0, 0];
  let vcount = 0;

  for (let y = 0; y < N; y++) {
    for (let z = 0; z < N; z++) {
      for (let x = 0; x < N; x++) {
        const i = (y + 1) * STRIDE[1] + (z + 1) * STRIDE[2] + (x + 1);
        const id = pad[i];
        if (!BLOCK_SOLID[id]) continue;

        base[0] = x;
        base[1] = y;
        base[2] = z;
        const jitter = 0.94 + 0.06 * hash3(chunk.cx * N + x, chunk.cy * N + y, chunk.cz * N + z);
        const cr = BLOCK_LINEAR[id * 3] * jitter;
        const cg = BLOCK_LINEAR[id * 3 + 1] * jitter;
        const cb = BLOCK_LINEAR[id * 3 + 2] * jitter;

        for (let a = 0; a < 3; a++) {
          const u = (a + 1) % 3;
          const v = (a + 2) % 3;
          const su = STRIDE[u];
          const sv = STRIDE[v];
          for (let s = 1; s >= -1; s -= 2) {
            const layer = i + s * STRIDE[a];
            if (BLOCK_SOLID[pad[layer]]) continue;

            const shade = AXIS_SHADE[a][s > 0 ? 1 : 0];
            const order = s > 0 ? ORDER_POS : ORDER_NEG;
            for (let k = 0; k < 4; k++) {
              const cu = order[k * 2];
              const cv = order[k * 2 + 1];
              const du = cu ? su : -su;
              const dv = cv ? sv : -sv;
              const s1 = BLOCK_SOLID[pad[layer + du]];
              const s2 = BLOCK_SOLID[pad[layer + dv]];
              const c = BLOCK_SOLID[pad[layer + du + dv]];
              const level = s1 && s2 ? 0 : 3 - (s1 + s2 + c);
              ao[k] = level;

              pos[a] = base[a] + (s > 0 ? 1 : 0);
              pos[u] = base[u] + cu;
              pos[v] = base[v] + cv;
              positions.push(pos[0], pos[1], pos[2]);
              const b = shade * AO_TABLE[level];
              colors.push(cr * b, cg * b, cb * b);
            }

            // AO 이방성 보정: 대각선 방향을 밝기 차이가 작은 쪽으로 고른다
            if (ao[0] + ao[2] > ao[1] + ao[3]) {
              indices.push(vcount, vcount + 1, vcount + 2, vcount, vcount + 2, vcount + 3);
            } else {
              indices.push(vcount + 1, vcount + 2, vcount + 3, vcount + 1, vcount + 3, vcount);
            }
            vcount += 4;
          }
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
  };
}
