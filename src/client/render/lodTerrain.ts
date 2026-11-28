/**
 * 먼 지형(LOD): 정밀 청크가 닿지 않는 먼 곳의 섬을 높이 격자 메시로 그린다.
 *
 * 청크를 만들지 않고 월드 생성기의 지표 높이(WorldGen.surfaceAt)만 쓰므로 싸다.
 * 정사각 타일(128 블록)마다 높이를 샘플링해 메시 하나를 만든다. 멀수록 샘플 간격이 성기다 (4 → 8 → 16 블록).
 * 정밀 청크가 그려지는 구역은 뚫어 두어(그 칸은 그리지 않는다) 겹쳐 그리지 않는다.
 * 물은 그리지 않는다: 바닷물은 renderer 의 먼바다 판이 덮는다. 물속 부분은 그리지 않고 수면 바로 아래에서 자른다.
 * 나무·플레이어가 바꾼 블록은 반영하지 않는다 (멀어서 안 보인다).
 */
import * as THREE from 'three';
import { BLOCK_LINEAR, Block } from '../../shared/world/blocks';
import { SEA_LEVEL } from '../../shared/core/constants';
import type { WorldGenerator } from '../../shared/world/worldgen';

const TS = 128; // 타일 한 변 (블록)
const SINK = 0.6; // 정밀 청크 경계에서 겹쳐도 가려지도록 살짝 가라앉힌다
const LIGHT = new THREE.Vector3(0.35, 0.8, 0.45).normalize();

interface Tile {
  tx: number;
  tz: number;
  /** 샘플 간격 (블록) */
  step: number;
  heights: Float32Array | null;
  mesh: THREE.Mesh | null;
  /** 한 번이라도 만들었다 (그릴 게 없어 메시가 null 이어도 true) */
  built: boolean;
  /** 뚫린 구역 서명 (바뀌면 다시 만든다) */
  holeKey: string;
}

/** 거리(블록)에 따른 샘플 간격 */
export function lodStep(distBlocks: number): number {
  return distBlocks < 384 ? 4 : distBlocks < 768 ? 8 : 16;
}

export class LodTerrain {
  private readonly tiles = new Map<string, Tile>();
  private farBlocks = 512;
  private centerKey = '';
  private queue: Tile[] = [];
  private hole = { x0: 1, x1: 0, z0: 1, z1: 0 }; // 정밀 청크 열 범위(청크 좌표, 포함)
  private holeKey = '';
  private enabled = true;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly gen: WorldGenerator,
    private readonly material: THREE.Material,
  ) {}

  get tileCount(): number {
    return this.tiles.size;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = on;
  }

  /** 보이는 거리(청크). 바뀌면 다음 update 에서 타일을 다시 정한다 */
  setFarChunks(chunks: number): void {
    this.farBlocks = chunks * 16;
    this.centerKey = '';
  }

  /**
   * 매 프레임. (pcx, pcz): 플레이어의 청크 좌표, detailRadius: 정밀 청크가 그려지는 수평 청크 반경.
   * budgetMs 안에서 타일을 만든다.
   */
  update(px: number, pz: number, pcx: number, pcz: number, detailRadius: number, budgetMs: number): void {
    if (!this.enabled) return;
    const hole = { x0: pcx - detailRadius + 1, x1: pcx + detailRadius - 1, z0: pcz - detailRadius + 1, z1: pcz + detailRadius - 1 };
    const hk = `${hole.x0},${hole.x1},${hole.z0},${hole.z1}`;
    const key = `${Math.floor(px / 32)},${Math.floor(pz / 32)},${hk},${this.farBlocks}`;
    if (key !== this.centerKey) {
      this.centerKey = key;
      this.hole = hole;
      this.holeKey = hk;
      this.plan(px, pz);
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budgetMs) this.build(this.queue.shift()!, px, pz);
  }

  /** 필요한 타일을 고르고, 다시 만들어야 하는 것을 가까운 순으로 줄 세운다. 멀어진 타일은 지운다 */
  private plan(px: number, pz: number): void {
    const R = this.farBlocks + TS;
    const need: { t: Tile; d: number }[] = [];
    const live = new Set<string>();
    const tx0 = Math.floor((px - R) / TS), tx1 = Math.floor((px + R) / TS);
    const tz0 = Math.floor((pz - R) / TS), tz1 = Math.floor((pz + R) / TS);
    for (let tz = tz0; tz <= tz1; tz++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const cx = (tx + 0.5) * TS, cz = (tz + 0.5) * TS;
        const d = Math.hypot(cx - px, cz - pz);
        if (d > this.farBlocks + TS * 0.71) continue;
        const k = `${tx},${tz}`;
        live.add(k);
        let t = this.tiles.get(k);
        if (!t) {
          t = { tx, tz, step: 0, heights: null, mesh: null, built: false, holeKey: '' };
          this.tiles.set(k, t);
        }
        const step = lodStep(d);
        const hk = this.holeFor(t);
        if (t.step !== step || t.holeKey !== hk || !t.built) need.push({ t, d });
      }
    need.sort((a, b) => a.d - b.d);
    this.queue = need.map((n) => n.t);
    for (const [k, t] of this.tiles) {
      if (live.has(k)) continue;
      this.drop(t);
      this.tiles.delete(k);
    }
  }

  /** 이 타일에 겹치는 뚫린 구역 서명 (겹치지 않으면 빈 문자열) */
  private holeFor(t: Tile): string {
    const h = this.hole;
    const c0x = Math.floor((t.tx * TS) / 16), c1x = Math.floor(((t.tx + 1) * TS - 1) / 16);
    const c0z = Math.floor((t.tz * TS) / 16), c1z = Math.floor(((t.tz + 1) * TS - 1) / 16);
    if (h.x1 < c0x || h.x0 > c1x || h.z1 < c0z || h.z0 > c1z) return '';
    return this.holeKey;
  }

  private build(t: Tile, px: number, pz: number): void {
    const d = Math.hypot((t.tx + 0.5) * TS - px, (t.tz + 0.5) * TS - pz);
    const step = lodStep(d);
    const S = TS / step;
    const N = S + 1;
    if (!t.heights || t.step !== step) {
      const h = new Float32Array(N * N);
      const x0 = t.tx * TS, z0 = t.tz * TS;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = this.gen.surfaceAt(x0 + i * step, z0 + j * step);
      t.heights = h;
      t.step = step;
    }
    t.holeKey = this.holeFor(t);
    this.drop(t);
    const mesh = this.mesh(t, S, N, step);
    if (mesh) {
      mesh.visible = this.enabled;
      this.scene.add(mesh);
    }
    t.mesh = mesh;
    t.built = true;
  }

  private mesh(t: Tile, S: number, N: number, step: number): THREE.Mesh | null {
    const h = t.heights!;
    const x0 = t.tx * TS, z0 = t.tz * TS;
    const hole = this.hole;
    const inHole = t.holeKey !== '';
    const P: number[] = [], C: number[] = [], I: number[] = [];
    const used = new Int32Array(N * N).fill(-1);
    const H = (i: number, j: number) => h[Math.max(0, Math.min(S, j)) * N + Math.max(0, Math.min(S, i))];
    const vertex = (i: number, j: number): number => {
      const k = j * N + i;
      if (used[k] >= 0) return used[k];
      const y = h[k];
      // 법선: 중앙 차분. 빛을 받는 정도로 명암을 준다
      const nx = (H(i - 1, j) - H(i + 1, j)) / (2 * step), nz = (H(i, j - 1) - H(i, j + 1)) / (2 * step);
      const inv = 1 / Math.hypot(nx, 1, nz);
      const lit = Math.max(0, nx * inv * LIGHT.x + inv * LIGHT.y + nz * inv * LIGHT.z);
      const shade = 0.62 + 0.45 * lit;
      const steep = Math.hypot(nx, nz);
      // 색: 해변(모래) · 산꼭대기(돌) · 보통(풀). 가파르면 돌/흙이 드러난다
      let id: number = Block.Grass;
      if (y <= SEA_LEVEL + 1) id = Block.Sand;
      else if (y >= SEA_LEVEL + 20) id = Block.Stone;
      else if (steep > 1.1) id = Block.Stone;
      else if (steep > 0.7) id = Block.Dirt;
      C.push(BLOCK_LINEAR[id * 3] * shade, BLOCK_LINEAR[id * 3 + 1] * shade, BLOCK_LINEAR[id * 3 + 2] * shade);
      // 높이 y 는 가장 위 고체 블록의 y 이므로 윗면은 y + 1. 물속 부분은 그리지 않고 수면 바로 아래에서 평평하게 자른다:
      // 가까운 반투명 물을 통해 물속 비탈이 비치면 섬 아래에 유령 같은 윤곽이 보이기 때문이다 (먼바다 판은 정밀 구역 안에는 없다)
      P.push(x0 + i * step, Math.max(y + 0.5 - SINK, SEA_LEVEL - 0.35), z0 + j * step);
      return (used[k] = P.length / 3 - 1);
    };
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        const a = h[j * N + i], b = h[j * N + i + 1], c = h[(j + 1) * N + i], d = h[(j + 1) * N + i + 1];
        if (Math.max(a, b, c, d) < SEA_LEVEL) continue; // 완전히 물 아래: 그리지 않는다
        if (inHole) {
          const ccx = (x0 + i * step) >> 4, ccz = (z0 + j * step) >> 4;
          if (ccx >= hole.x0 && ccx <= hole.x1 && ccz >= hole.z0 && ccz <= hole.z1) continue;
        }
        const v00 = vertex(i, j), v10 = vertex(i + 1, j), v01 = vertex(i, j + 1), v11 = vertex(i + 1, j + 1);
        // 대각선은 더 낮은 쪽을 가로질러 능선이 자연스럽게 보이게 한다
        if (Math.abs(a - d) < Math.abs(b - c)) I.push(v00, v01, v11, v00, v11, v10);
        else I.push(v00, v01, v10, v10, v01, v11);
      }
    if (!I.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3), 1)); // 먼 지형에는 등불 빛이 없다
    g.setIndex(I);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  private drop(t: Tile, clearHeights = false): void {
    if (clearHeights) t.built = false;
    if (t.mesh) {
      this.scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      t.mesh = null;
    }
    if (clearHeights) t.heights = null;
  }

  dispose(): void {
    for (const t of this.tiles.values()) this.drop(t, true);
    this.tiles.clear();
    this.queue = [];
    this.centerKey = '';
  }
}
