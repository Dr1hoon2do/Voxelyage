/**
 * WorldGen — 청크 하나의 블록을 만든다.
 *   해저 지형(여울 포함) → 구조물(섬)로 지표 조정 → 바다를 물 블록으로 채움 → 구조물 배치(나무)
 */
import { Block } from './blocks';
import { CONFIG } from '../core/config';
import { CHUNK_SIZE as N, CHUNK_VOLUME, SEA_LEVEL, SEA_Y } from '../core/constants';
import { fbm2, smoothstep } from '../core/noise';
import { StructurePlanner, type BlockWriter, type StructureInstance } from './structures';
import { IslandType, type HarborSite } from './structures/island';
import type { SiteInfo, SiteKind } from './structures/sites';

/** 구조물 영향 전 해저 높이: 깊은 바다 마스크와 여울 (월드 생성 v1, v2 공통) */
export function seabedHeight(seed: number, x: number, z: number): number {
  const w = CONFIG.world;
  // 큰 규모의 마스크: 높으면 깊은 바다(해저가 한참 아래), 낮으면 얕은 바다
  const deep = smoothstep(1 - w.deepChance - 0.1, 1 - w.deepChance + 0.1, fbm2(x * 0.0022, z * 0.0022, seed + 17, 3));
  const depth = w.seabedDepth + (w.deepDepth - w.seabedDepth) * deep;
  let h = SEA_LEVEL - depth + (fbm2(x * 0.02, z * 0.02, seed, 3) - 0.5) * w.seabedWobble;
  // 여울: 가끔 해저가 수면 가까이 솟는다 (좌초 위험)
  const s = smoothstep(1 - w.shoalChance, 1.0 - w.shoalChance + 0.14, fbm2(x * 0.011, z * 0.011, seed + 5, 2));
  h += s * 15 * (1 - deep); // 깊은 바다에는 여울이 없다
  return Math.min(h, SEA_LEVEL - 2);
}

/** 월드 생성기가 밖에 내놓는 것 (v1 섬, v2 대륙이 같은 모양을 따른다) */
export interface WorldGenerator {
  readonly seed: number;
  /** 월드 생성 규칙 버전. 저장에 기록되어, 이전 저장은 이전 규칙으로 계속 열린다 */
  readonly version: number;
  harborSites(x0: number, z0: number, x1: number, z1: number): HarborSite[];
  baseSurface(x: number, z: number): number;
  /** (x,z) 위치의 최종 지표 높이 (가장 위 고체 블록의 y) */
  surfaceAt(x: number, z: number): number;
  generate(cx: number, cy: number, cz: number): Uint8Array;
  /** 새 게임을 시작할 해안의 자리 (없으면 null: 시작 섬 북쪽 바다의 배를 쓴다) */
  startSite(): { x: number; z: number } | null;
  /** (x,z) 의 물이 마실 수 있는 민물(개울, 호수)인가. 바다는 false */
  isFreshColumn(x: number, z: number): boolean;
  /** 사각형 안(과 겹치는)의 보스 둥지, 마을, 던전 자리 (월드 생성 v4 부터. 그 전에는 없다) */
  sites(kind: SiteKind, x0: number, z0: number, x1: number, z1: number): SiteInfo[];
}

export class WorldGen implements WorldGenerator {
  readonly version = 1;
  readonly planner: StructurePlanner;
  private readonly near: StructureInstance[] = [];
  private readonly tmp: StructureInstance[] = [];
  private readonly columns = new Map<number, Int16Array>();
  private readonly islands: IslandType;

  constructor(readonly seed: number) {
    this.islands = new IslandType();
    this.planner = new StructurePlanner([this.islands], seed);
  }

  startSite(): { x: number; z: number } | null {
    return null;
  }
  isFreshColumn(): boolean {
    return false;
  }
  sites(): SiteInfo[] {
    return [];
  }

  /** 사각형 안(과 겹치는 섬)의 항구 자리들 */
  harborSites(x0: number, z0: number, x1: number, z1: number): HarborSite[] {
    const out: HarborSite[] = [];
    const list: StructureInstance[] = [];
    const n = this.planner.query(x0, z0, x1, z1, list);
    for (let i = 0; i < n; i++) {
      const s = this.islands.harborSite(list[i], (x, z) => this.surfaceAt(x, z));
      if (s && s.x >= x0 && s.x <= x1 && s.z >= z0 && s.z <= z1) out.push(s);
    }
    return out;
  }

  /** 구조물 영향 전 해저 높이 */
  baseSurface(x: number, z: number): number {
    return seabedHeight(this.seed, x, z);
  }

  private heightIn(list: StructureInstance[], n: number, x: number, z: number): number {
    let hf = this.baseSurface(x, z);
    for (let i = 0; i < n; i++) {
      const s = list[i];
      if (s.type.usesSurface && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) hf = s.type.surface(s, x, z, hf);
    }
    return Math.round(hf);
  }

  /** (x,z) 위치의 최종 지표 높이 (가장 위 고체 블록의 y) */
  surfaceAt(x: number, z: number): number {
    const n = this.planner.query(x, z, x, z, this.tmp);
    return this.heightIn(this.tmp, n, x, z);
  }

  private column(cx: number, cz: number, near: StructureInstance[], n: number): Int16Array {
    const key = (cx + 32768) * 65536 + (cz + 32768);
    let col = this.columns.get(key);
    if (!col) {
      col = new Int16Array(N * N);
      for (let lz = 0; lz < N; lz++) for (let lx = 0; lx < N; lx++) col[lz * N + lx] = this.heightIn(near, n, cx * N + lx, cz * N + lz);
      if (this.columns.size > 600) this.columns.delete(this.columns.keys().next().value as number);
      this.columns.set(key, col);
    }
    return col;
  }

  generate(cx: number, cy: number, cz: number): Uint8Array {
    const data = new Uint8Array(CHUNK_VOLUME);
    const x0 = cx * N, y0 = cy * N, z0 = cz * N;
    if (y0 > CONFIG.world.maxGenY) return data;

    const near = this.near;
    const n = this.planner.query(x0, z0, x0 + N - 1, z0 + N - 1, near);
    const col = this.column(cx, cz, near, n);
    for (let lz = 0; lz < N; lz++) {
      for (let lx = 0; lx < N; lx++) {
        const h = col[lz * N + lx];
        const beach = h <= SEA_LEVEL + 1;
        const peak = h >= SEA_LEVEL + 20;
        for (let ly = 0; ly < N; ly++) {
          const y = y0 + ly;
          let id: number;
          if (y > h) {
            if (y > SEA_Y) break;
            id = Block.Water;
          } else if (y === h) id = beach ? Block.Sand : peak ? Block.Stone : Block.Grass;
          else if (y >= h - 3) id = beach ? Block.Sand : Block.Dirt;
          else id = Block.Stone;
          data[lx + (lz << 4) + (ly << 8)] = id;
        }
      }
    }

    // 구조물 배치 (나무 등)
    const W: BlockWriter = {
      x0,
      y0,
      z0,
      set(x, y, z, id) {
        if (x < x0 || x >= x0 + N || y < y0 || y >= y0 + N || z < z0 || z >= z0 + N) return;
        data[x - x0 + ((z - z0) << 4) + ((y - y0) << 8)] = id;
      },
      get(x, y, z) {
        if (x < x0 || x >= x0 + N || y < y0 || y >= y0 + N || z < z0 || z >= z0 + N) return -1;
        return data[x - x0 + ((z - z0) << 4) + ((y - y0) << 8)];
      },
    };
    const heightAt = (x: number, z: number) => this.surfaceAt(x, z);
    // build 안에서 planner.query 를 다시 쓰므로 near 는 복사해서 순회
    const list = near.slice(0, n);
    for (const s of list) if (s.type.usesBuild) s.type.build(s, W, heightAt);
    return data;
  }
}
