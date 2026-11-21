/**
 * Chunk — 16×16×16 블록. Uint8Array 하나에 저장 (인덱스 = lx + lz*16 + ly*256).
 * World — 청크 보관, 블록 읽기/쓰기, 변경 추적(dirty = 저장, touched = 다시 메싱).
 * 월드 본체와 선박 몸체(로컬 복셀)가 같은 클래스를 쓴다.
 */
import { Block, BLOCK_SOLID } from './blocks';
import { CHUNK_VOLUME, WORLD_HEIGHT, WORLD_HEIGHT_CHUNKS } from './constants';

export const chunkKey = (cx: number, cy: number, cz: number): number =>
  (cx + 2048) * 16777216 + (cy + 2048) * 4096 + (cz + 2048);

export const NB6: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export class Chunk {
  readonly k: number;
  constructor(
    readonly cx: number,
    readonly cy: number,
    readonly cz: number,
    public data: Uint8Array,
    public modified = false,
  ) {
    this.k = chunkKey(cx, cy, cz);
  }
}

export interface WorldOptions {
  /** 청크 내용을 만드는 함수. 없으면 빈 청크 */
  generate?: (cx: number, cy: number, cz: number) => Uint8Array;
  /** 읽기만 해도 없는 청크를 만든다 (테스트·서버). 끄면 missing 을 돌려준다 */
  autoGenerate?: boolean;
  /** 쓰기가 없는 청크를 만들어도 되는가 (선박 몸체) */
  createOnSet?: boolean;
  /** 로드되지 않은 칸의 값. 월드 본체는 -1 (충돌 시 벽으로 취급), 선박 몸체는 0 */
  missing?: number;
  /** 월드 높이 [0, 128) 제한 */
  bounded?: boolean;
}

export class World {
  readonly chunks = new Map<number, Chunk>();
  readonly saved = new Map<number, Uint8Array>(); // 수정된 청크 데이터 (세이브/언로드된 것)
  readonly dirty = new Set<number>(); // 마지막 저장 이후 바뀐 청크
  readonly touched = new Set<Chunk>(); // 다시 메싱할 청크
  onBlockChange: ((x: number, y: number, z: number, oldId: number, newId: number) => void) | null = null;

  private readonly gen: ((cx: number, cy: number, cz: number) => Uint8Array) | undefined;
  private readonly auto: boolean;
  private readonly createOnSet: boolean;
  private readonly missing: number;
  readonly bounded: boolean;

  constructor(opts: WorldOptions = {}) {
    this.gen = opts.generate;
    this.auto = opts.autoGenerate ?? false;
    this.createOnSet = opts.createOnSet ?? false;
    this.missing = opts.missing ?? -1;
    this.bounded = opts.bounded ?? true;
  }

  /** 없으면 생성(또는 저장본 로드)한다. 월드 높이 밖이면 undefined */
  ensureChunk(cx: number, cy: number, cz: number): Chunk | undefined {
    if (this.bounded && (cy < 0 || cy >= WORLD_HEIGHT_CHUNKS)) return undefined;
    const k = chunkKey(cx, cy, cz);
    let c = this.chunks.get(k);
    if (c) return c;
    const sv = this.saved.get(k);
    c = new Chunk(cx, cy, cz, sv ?? (this.gen ? this.gen(cx, cy, cz) : new Uint8Array(CHUNK_VOLUME)), !!sv);
    this.chunks.set(k, c);
    return c;
  }

  getChunk(cx: number, cy: number, cz: number): Chunk | undefined {
    return this.chunks.get(chunkKey(cx, cy, cz));
  }

  hasChunkAt(x: number, y: number, z: number): boolean {
    const fy = Math.floor(y);
    if (this.bounded && (fy < 0 || fy >= WORLD_HEIGHT)) return true;
    return this.chunks.has(chunkKey(Math.floor(x) >> 4, fy >> 4, Math.floor(z) >> 4));
  }

  getBlock(x: number, y: number, z: number): number {
    if (this.bounded) {
      if (y >= WORLD_HEIGHT) return Block.Air;
      if (y < 0) return Block.Stone;
    }
    let c = this.chunks.get(chunkKey(x >> 4, y >> 4, z >> 4));
    if (!c) {
      if (!this.auto) return this.missing;
      c = this.ensureChunk(x >> 4, y >> 4, z >> 4);
      if (!c) return Block.Air;
    }
    return c.data[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)];
  }

  /** 충돌 판정용. 로드되지 않은 곳은 벽 */
  isSolid(x: number, y: number, z: number): boolean {
    const b = this.getBlock(x, y, z);
    return b < 0 ? true : BLOCK_SOLID[b] === 1;
  }

  /** 블록 쓰기. 바뀌었으면 true. 다시 그릴 청크(경계 이웃 포함)는 touched 에 쌓인다 */
  setBlock(x: number, y: number, z: number, id: number): boolean {
    if (this.bounded && (y < 0 || y >= WORLD_HEIGHT)) return false;
    let c = this.chunks.get(chunkKey(x >> 4, y >> 4, z >> 4));
    if (!c) {
      if (!this.createOnSet && !this.auto) return false;
      c = this.ensureChunk(x >> 4, y >> 4, z >> 4);
      if (!c) return false;
    }
    const lx = x & 15, ly = y & 15, lz = z & 15;
    const i = lx + (lz << 4) + (ly << 8);
    const old = c.data[i];
    if (old === id) return false;
    c.data[i] = id;
    c.modified = true;
    this.dirty.add(c.k);
    this.touched.add(c);
    const add = (dx: number, dy: number, dz: number) => {
      const n = this.chunks.get(chunkKey(c!.cx + dx, c!.cy + dy, c!.cz + dz));
      if (n) this.touched.add(n);
    };
    // AO 때문에 모서리·대각선 이웃도 영향을 받는다
    const ox = lx === 0 ? -1 : lx === 15 ? 1 : 0;
    const oy = ly === 0 ? -1 : ly === 15 ? 1 : 0;
    const oz = lz === 0 ? -1 : lz === 15 ? 1 : 0;
    for (let dy = Math.min(0, oy); dy <= Math.max(0, oy); dy++)
      for (let dz = Math.min(0, oz); dz <= Math.max(0, oz); dz++)
        for (let dx = Math.min(0, ox); dx <= Math.max(0, ox); dx++) if (dx || dy || dz) add(dx, dy, dz);
    this.onBlockChange?.(x, y, z, old, id);
    return true;
  }

  /** 청크를 메모리에서 내린다. 수정된 청크는 saved 에 보관 */
  unload(c: Chunk): void {
    if (c.modified) this.saved.set(c.k, c.data);
    this.chunks.delete(c.k);
  }

  loadSaved(entries: Iterable<[number, Uint8Array]>): void {
    for (const [k, d] of entries) this.saved.set(k, d);
  }

  /** 저장할 청크 [키, 데이터] 를 꺼내고 dirty 를 비운다 */
  takeDirty(): [number, Uint8Array][] {
    const out: [number, Uint8Array][] = [];
    for (const k of this.dirty) {
      const c = this.chunks.get(k);
      const d = c ? c.data : this.saved.get(k);
      if (d) out.push([k, d]);
    }
    this.dirty.clear();
    return out;
  }
}
