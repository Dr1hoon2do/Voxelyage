/**
 * 청크 메싱 (대구멍 강하의 mesher.js 와 같은 방식).
 * 청크와 이웃 26개를 18³ 패딩 배열로 펼친 뒤, 보이는 면만 만들고 꼭짓점마다 AO 로 어둡기를 준다.
 * 출력은 순수 타입 배열이라 Three.js 없이 Worker/서버에서도 돌릴 수 있다.
 * 일반 블록은 solid, 물은 water 메시로 따로 나온다 (물은 반투명 재질을 쓴다).
 */
import { BLOCK_INFO, Block } from './blocks';
import { faceTile } from './blockTiles';
import { ATLAS_COLS, ATLAS_ROWS, T_WHITE } from './tiles';
import { BLOCK_FULL, BLOCK_JOIN, BLOCK_MODEL } from './blockmodels';
import { CONFIG } from '../core/config';
import { SEA_LEVEL, WATER_TOP, crackStage } from '../core/constants';
import { hash3 } from '../core/noise';
import { chunkKey, type Chunk, type World } from './world';
import { bakeGlow, lampsAround } from './lampLight';

export interface MeshOut {
  positions: Float32Array;
  colors: Float32Array;
  /** 정점마다 아틀라스 좌표 (고체 메시만, 물은 없다) */
  uvs?: Float32Array;
  indices: Uint32Array;
  /** 정점마다 등불 빛 0~1 (고체 메시만). 밤에 셰이더가 쓴다 */
  glow?: Float32Array;
}
export interface ChunkMeshes {
  solid: MeshOut | null;
  water: MeshOut | null;
}

/* 면 테이블: 0:+x 1:-x 2:+y 3:-y 4:+z 5:-z */
const NB = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FC = [
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]],
  [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]],
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]],
];
const SH = [0.8, 0.72, 1.0, 0.55, 0.88, 0.76]; // 면 방향별 기본 밝기
const AOF = [0.45, 0.68, 0.86, 1.0]; // AO 단계별 밝기
const dl = (a: number[]): number => a[0] + 18 * a[2] + 324 * a[1]; // 18³ 패딩 배열 오프셋
const AOD = FC.map((fc, f) => {
  const n = NB[f];
  const an = n[0] ? 0 : n[1] ? 1 : 2;
  const pa = (an + 1) % 3, pb = (an + 2) % 3;
  return fc.map((cc) => {
    const ua = [0, 0, 0], ub = [0, 0, 0];
    ua[pa] = cc[pa] ? 1 : -1;
    ub[pb] = cc[pb] ? 1 : -1;
    const s = (...v: number[][]) => [0, 1, 2].map((i) => v.reduce((t, x) => t + x[i], 0));
    return [dl(s(n, ua)), dl(s(n, ub)), dl(s(n, ua, ub))];
  });
});
const FDELTA = NB.map(dl);

/** 타일 안 좌표(lu 오른쪽, lv 위쪽, 0~1) → 아틀라스 좌표. 가장자리 이웃 타일이 섞이지 않게 살짝 안쪽으로 모은다 */
const EDGE = 0.002;
const clampT = (t: number): number => Math.min(1 - EDGE, Math.max(EDGE, t));
const atlasU = (tile: number, lu: number): number => ((tile % ATLAS_COLS) + clampT(lu)) / ATLAS_COLS;
const atlasV = (tile: number, lv: number): number => (Math.floor(tile / ATLAS_COLS) + 1 - clampT(lv)) / ATLAS_ROWS;
/** 블록 면 f 의 모서리(0/1 좌표 c)가 타일의 어디인가 */
function faceUv(f: number, c: number[], out: number[]): void {
  switch (f) {
    case 0: out[0] = c[2]; out[1] = c[1]; break;
    case 1: out[0] = 1 - c[2]; out[1] = c[1]; break;
    case 2:
    case 3: out[0] = c[0]; out[1] = c[2]; break;
    case 4: out[0] = c[0]; out[1] = c[1]; break;
    default: out[0] = 1 - c[0]; out[1] = c[1];
  }
}
const fuv = [0, 0];

const pad = new Uint8Array(18 * 18 * 18);
const nbData: (Uint8Array | null)[] = new Array(27).fill(null);

function buildPad(world: World, c: Chunk): void {
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const n = dx === 0 && dy === 0 && dz === 0 ? c : world.chunks.get(chunkKey(c.cx + dx, c.cy + dy, c.cz + dz));
        nbData[dx + 1 + 3 * (dz + 1 + 3 * (dy + 1))] = n ? n.data : null;
      }
  for (let py = 0; py < 18; py++) {
    const oy = py === 0 ? -1 : py === 17 ? 1 : 0, ly = py === 0 ? 15 : py === 17 ? 0 : py - 1;
    for (let pz = 0; pz < 18; pz++) {
      const oz = pz === 0 ? -1 : pz === 17 ? 1 : 0, lz = pz === 0 ? 15 : pz === 17 ? 0 : pz - 1;
      for (let px = 0; px < 18; px++) {
        const ox = px === 0 ? -1 : px === 17 ? 1 : 0, lx = px === 0 ? 15 : px === 17 ? 0 : px - 1;
        const d = nbData[ox + 1 + 3 * (oz + 1 + 3 * (oy + 1))];
        pad[px + 18 * (pz + 18 * py)] = d ? d[lx + (lz << 4) + (ly << 8)] : 0;
      }
    }
  }
}

/* 균열 무늬: 8×8 칸의 어두운 선. 변형 4가지 × 단계 1~3 (앞 단계를 포함하며 점점 늘어난다) */
const CRACK: Uint8Array[][] = [];
{
  let seed = 90210;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let v = 0; v < 4; v++) {
    const mask = new Uint8Array(64);
    const pts: [number, number][] = [[2 + Math.floor(rnd() * 4), 2 + Math.floor(rnd() * 4)]];
    const stages: Uint8Array[] = [new Uint8Array(64)];
    for (const [walks, len] of [[2, 4], [2, 5], [3, 5]]) {
      for (let w = 0; w < walks; w++) {
        let [x, y] = pts[Math.floor(rnd() * pts.length)];
        let dx = rnd() < 0.5 ? -1 : 1, dy = rnd() < 0.5 ? -1 : 1;
        for (let i = 0; i < len; i++) {
          mask[x + y * 8] = 1;
          pts.push([x, y]);
          const r = rnd();
          if (r < 0.45) x += dx;
          else if (r < 0.9) y += dy;
          else { x += dx; y += dy; }
          if (rnd() < 0.2) dx = -dx;
          if (rnd() < 0.2) dy = -dy;
          x = Math.max(0, Math.min(7, x));
          y = Math.max(0, Math.min(7, y));
        }
      }
      stages.push(mask.slice());
    }
    CRACK.push(stages);
  }
}
const CRACK_DARK = [1, 0.94, 0.88, 0.82]; // 단계별 전체 어둡기
const crackPos = [0, 0, 0];

const ao = [0, 0, 0, 0];

/** hide: 그리지 않을 블록 표(id 로 찾는 0/1, 선박의 돛·풍향계처럼 따로 그리는 것). 이웃 면 가림 계산에서도 빈 칸으로 본다 */
export function meshChunk(world: World, c: Chunk, hide?: Uint8Array, underwaterTint = false): ChunkMeshes {
  buildPad(world, c);
  if (hide) for (let i = 0; i < pad.length; i++) if (hide[pad[i]]) pad[i] = 0;
  const d = c.data;
  const dmg = c.damage;
  const ox = c.cx * 16, oy = c.cy * 16, oz = c.cz * 16;
  const P: number[] = [], Co: number[] = [], I: number[] = [], U: number[] = [];
  const wP: number[] = [], wCo: number[] = [], wI: number[] = [];
  let nv = 0, wv = 0;
  const [wr, wg, wb] = CONFIG.render.waterColor;

  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const id = d[lx + (lz << 4) + (ly << 8)];
        if (id === 0 || (hide && hide[id])) continue;
        const pi = lx + 1 + 18 * (lz + 1 + 18 * (ly + 1));

        if (id === Block.Water) {
          const topY = BLOCK_FULL[pad[pi + FDELTA[2]]] || pad[pi + FDELTA[2]] === Block.Water ? 1 : WATER_TOP;
          for (let f = 0; f < 6; f++) {
            const nid = pad[pi + FDELTA[f]];
            if (nid === Block.Water || BLOCK_FULL[nid]) continue;
            const fc = FC[f];
            const k = f === 2 ? 1 : 0.82 + 0.05 * f;
            for (let v = 0; v < 4; v++) {
              wP.push(lx + fc[v][0], ly + (fc[v][1] ? topY : 0), lz + fc[v][2]);
              wCo.push(wr * k, wg * k, wb * k);
            }
            wI.push(wv, wv + 1, wv + 2, wv, wv + 2, wv + 3);
            wv += 4;
          }
          continue;
        }

        const wx = ox + lx, wy = oy + ly, wz = oz + lz;
        const emissive = BLOCK_INFO[id].emissive === true;
        // 누적 피해: 체력이 25% 깎일 때마다 균열 무늬가 늘고 조금씩 칙칙해진다
        const stage = dmg ? crackStage(dmg[lx + (lz << 4) + (ly << 8)]) : 0;
        const crack = CRACK_DARK[stage];

        // 모양 있는 블록(조타륜 등): 타일을 입힌 상자들로 그린다. 이웃을 가리지 않고 AO 도 없다.
        // 상자 면의 그림은 블록 안 좌표(1/16 칸)를 그대로 타일 좌표로 쓴다 (이어 붙은 상자가 무늬가 이어진다)
        const model = BLOCK_MODEL[id];
        if (model) {
          const jit = (0.94 + 0.12 * hash3(wx, wy, wz)) * crack;
          for (const b of model) {
            if (b.join !== undefined && BLOCK_JOIN[pad[pi + FDELTA[b.join]]]) continue;
            if (b.stack && pad[pi + FDELTA[2]] !== id) continue; // 위 칸이 같은 블록일 때만
            for (let f = 0; f < 6; f++) {
              const fc = FC[f];
              const k = SH[f] * jit;
              const tile = b.tiles[f];
              // 칸 밖으로 튀어나온 상자(큰 바퀴)는 면의 왼쪽 아래를 타일 원점으로 삼는다
              const an = f >> 1; // 0 x, 1 y, 2 z
              const ua = an === 0 ? 2 : 0, va = an === 1 ? 2 : 1; // 면의 가로(u)·세로(v)에 쓰는 좌표 축
              const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1];
              const offU = lo[ua] < 0 || hi[ua] > 16 ? lo[ua] : 0, offV = lo[va] < 0 || hi[va] > 16 ? lo[va] : 0;
              for (let v = 0; v < 4; v++) {
                const qx = fc[v][0] ? b.x1 : b.x0, qy = fc[v][1] ? b.y1 : b.y0, qz = fc[v][2] ? b.z1 : b.z0;
                P.push(lx + qx / 16, ly + qy / 16, lz + qz / 16);
                Co.push(k, k, k);
                const q = [qx, qy, qz];
                let lu = (q[ua] - offU) / 16;
                if (f === 1 || f === 5) lu = 1 - lu;
                U.push(atlasU(tile, lu), atlasV(tile, (q[va] - offV) / 16));
              }
              I.push(nv, nv + 1, nv + 2, nv, nv + 2, nv + 3);
              nv += 4;
            }
          }
          continue;
        }
        for (let f = 0; f < 6; f++) {
          if (BLOCK_FULL[pad[pi + FDELTA[f]]]) continue;
          // 물속 깊이 4.5 칸 아래의 면은 무늬를 빼고 물 색 한 가지로 칠한다 (반투명 물 너머로 해저의 무늬가 비치지 않게)
          const tile = underwaterTint && SEA_LEVEL - (oy + ly + 0.5) > 4.5 ? T_WHITE : faceTile(id, f, wx, wy, wz);
          const fc = FC[f];
          const aod = AOD[f];
          for (let v = 0; v < 4; v++) {
            let k = crack;
            if (emissive) ao[v] = 3;
            else {
              const t = aod[v];
              const s1 = BLOCK_FULL[pad[pi + t[0]]];
              const s2 = BLOCK_FULL[pad[pi + t[1]]];
              const cr = BLOCK_FULL[pad[pi + t[2]]];
              ao[v] = s1 && s2 ? 0 : 3 - (s1 + s2 + cr);
              k = SH[f] * AOF[ao[v]] * crack;
            }
            P.push(lx + fc[v][0], ly + fc[v][1], lz + fc[v][2]);
            // 물속 깊이만큼 수면 색으로 물들인다: 반투명 물 너머로 해저가 선명하게 비치지 않게 (깊을수록 물과 같은 색)
            const dep = underwaterTint ? SEA_LEVEL - (oy + ly + fc[v][1]) : 0;
            if (dep > 0) {
              const m = Math.min(0.97, 1 - Math.exp(-dep * 0.16));
              Co.push(k + (wr * 0.95 - k) * m, k + (wg * 0.95 - k) * m, k + (wb * 0.95 - k) * m);
            } else Co.push(k, k, k);
            faceUv(f, fc[v], fuv);
            U.push(atlasU(tile, fuv[0]), atlasV(tile, fuv[1]));
          }
          // 대각선을 AO 가 자연스러운 쪽으로 뒤집는다
          if (ao[0] + ao[2] > ao[1] + ao[3]) I.push(nv, nv + 1, nv + 2, nv, nv + 2, nv + 3);
          else I.push(nv + 1, nv + 2, nv + 3, nv + 1, nv + 3, nv);
          nv += 4;
          if (stage > 0) {
            // 균열: 면 위에 살짝 띄운 어두운 칸들
            const n = NB[f];
            const an = n[0] ? 0 : n[1] ? 1 : 2, pa = (an + 1) % 3, pb = (an + 2) % 3;
            const pos = n[an] > 0;
            const h = Math.floor(hash3(wx + f * 5, wy, wz) * 4) & 3;
            const m = CRACK[h][stage];
            const dk = SH[f] * 0.3;
            const off = (pos ? 1 : 0) + n[an] * 0.004;
            for (let cell = 0; cell < 64; cell++) {
              if (!m[cell]) continue;
              const i = cell & 7, j = cell >> 3;
              for (let v = 0; v < 4; v++) {
                const ca = v === 1 || v === 2 ? 1 : 0, cb = v >= 2 ? 1 : 0;
                crackPos[an] = off;
                crackPos[pa] = (i + ca) / 8;
                crackPos[pb] = (j + cb) / 8;
                P.push(lx + crackPos[0], ly + crackPos[1], lz + crackPos[2]);
                Co.push(dk, dk, dk);
                U.push(atlasU(T_WHITE, 0.5), atlasV(T_WHITE, 0.5));
              }
              if (pos) I.push(nv, nv + 1, nv + 2, nv, nv + 2, nv + 3);
              else I.push(nv, nv + 2, nv + 1, nv, nv + 3, nv + 2);
              nv += 4;
            }
          }
        }
      }

  const out = (p: number[], co: number[], i: number[], uv?: number[]): MeshOut | null =>
    i.length ? { positions: new Float32Array(p), colors: new Float32Array(co), indices: new Uint32Array(i), uvs: uv ? new Float32Array(uv) : undefined } : null;
  const solid = out(P, Co, I, U);
  if (solid) solid.glow = bakeGlow(solid.positions, lampsAround(world, c), ox, oy, oz);
  return { solid, water: out(wP, wCo, wI) };
}
