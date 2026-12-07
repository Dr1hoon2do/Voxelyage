/**
 * 구조물 생성 아키텍처 (대구멍 강하의 structures.js 와 같은 방식)
 *
 * 세계를 spacing×spacing 블록 '지역(region)'으로 나누고, 종류마다 지역당 최대 1개를 둔다.
 * 위치·모양은 시드로 정해지므로 결정적이다 (서버/클라이언트가 같은 결과).
 * 지역 (0,0)은 원점을 가운데에 둔다.
 *
 * 생성 단계 (WorldGen이 청크마다 호출):
 *   surface(inst, x, z, h)   지표 높이 조정 → 새 높이(실수)
 *   build(inst, writer, ..)  지형·물이 끝난 뒤 블록 배치 (나무, 건물 등)
 */
import { hash2 } from '../core/noise';

export interface StructureInstance {
  type: StructureType;
  x: number;
  z: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

export interface BlockWriter {
  x0: number;
  y0: number;
  z0: number;
  set(x: number, y: number, z: number, id: number): void;
  /** 청크 밖이면 -1 */
  get(x: number, y: number, z: number): number;
}

export abstract class StructureType {
  spacing = 512;
  margin = 64;
  chance = 1;
  salt = 0;
  /** 인스턴스 영역 반폭의 최댓값 → 청크 주변 지역 탐색 범위 */
  maxHalf = 0;
  usesSurface = false;
  usesBuild = false;

  constructor(readonly id: string) {}

  configure(_seed: number): void {}

  /** 지역 (rx, rz)의 인스턴스. rand(i) → [0,1) 결정적 난수. 없으면 null */
  plan(rx: number, rz: number, rand: (i: number) => number): StructureInstance | null {
    if (rand(0) >= this.chance) return null;
    const S = this.spacing;
    const span = S - 2 * this.margin;
    const base = -S / 2 + this.margin;
    const x = Math.floor(rx * S + base + rand(1) * span);
    const z = Math.floor(rz * S + base + rand(2) * span);
    return this.create(x, z, rand);
  }

  abstract create(x: number, z: number, rand: (i: number) => number): StructureInstance | null;

  instance(x: number, z: number, half: number, data: unknown): StructureInstance {
    return { type: this, x, z, minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half, data };
  }

  surface(_inst: StructureInstance, _x: number, _z: number, h: number): number {
    return h;
  }
  build(_inst: StructureInstance, _w: BlockWriter, _heightAt: (x: number, z: number) => number): void {}
}

/** 세계 하나의 구조물 배치. 지역별 결과를 캐시한다 */
export class StructurePlanner {
  private readonly cache: Map<number, StructureInstance | null>[];

  constructor(
    readonly types: StructureType[],
    private readonly seed: number,
  ) {
    for (const t of types) t.configure(seed);
    this.cache = types.map(() => new Map());
  }

  get(ti: number, rx: number, rz: number): StructureInstance | null {
    const cache = this.cache[ti];
    const key = (rx + 32768) * 65536 + (rz + 32768);
    let inst = cache.get(key);
    if (inst === undefined) {
      const t = this.types[ti];
      inst = t.plan(rx, rz, (i) => hash2(rx * 977 + i, rz * 1013 + t.salt * 131, this.seed + 7919)) ?? null;
      cache.set(key, inst);
    }
    return inst;
  }

  /** 사각형 [x0,x1]×[z0,z1] 와 겹치는 인스턴스를 out 에 담고 개수를 돌려준다 (앞의 typeCount 종류만: 뒤 종류가 앞 종류의 높이를 물을 때 되돌아 부르지 않게) */
  query(x0: number, z0: number, x1: number, z1: number, out: StructureInstance[], typeCount = this.types.length): number {
    let n = 0;
    for (let ti = 0; ti < typeCount; ti++) {
      const t = this.types[ti];
      const S = t.spacing;
      const H = S / 2;
      const r = t.maxHalf;
      const rx0 = Math.floor((x0 - r + H) / S), rx1 = Math.floor((x1 + r + H) / S);
      const rz0 = Math.floor((z0 - r + H) / S), rz1 = Math.floor((z1 + r + H) / S);
      for (let rz = rz0; rz <= rz1; rz++)
        for (let rx = rx0; rx <= rx1; rx++) {
          const s = this.get(ti, rx, rz);
          if (s && s.maxX >= x0 && s.minX <= x1 && s.maxZ >= z0 && s.minZ <= z1) out[n++] = s;
        }
    }
    return n;
  }
}
