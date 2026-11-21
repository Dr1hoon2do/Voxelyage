import { Block } from './blocks';
import { Chunk } from './chunk';
import { CHUNK_SIZE, WORLD_HEIGHT, WORLD_HEIGHT_CHUNKS } from './constants';
import { BLOCK_SOLID } from './blocks';
import { TerrainGenerator } from './terrain';

export type ChunkGenerator = (chunk: Chunk) => void;

const borderOffsets = (l: number): number[] => (l === 0 ? [-1, 0] : l === CHUNK_SIZE - 1 ? [0, 1] : [0]);

export class World {
  readonly chunks = new Map<string, Chunk>();
  readonly terrain: TerrainGenerator;
  private readonly saved = new Map<string, Uint8Array>();
  private modified = new Set<Chunk>();

  /** 청크 내용이 바뀌어 다시 메싱해야 할 때 호출된다 (주변 청크 포함). */
  onChunkDirty: ((chunk: Chunk) => void) | null = null;

  constructor(
    readonly seed: number,
    private readonly generator?: ChunkGenerator,
  ) {
    this.terrain = new TerrainGenerator(seed);
  }

  static key(cx: number, cy: number, cz: number): string {
    return `${cx},${cy},${cz}`;
  }

  /** 저장된(플레이어가 수정한) 청크 데이터를 등록한다. 아직 로드되지 않은 청크에만 적용된다. */
  loadSaved(entries: Iterable<[string, Uint8Array]>): void {
    for (const [k, v] of entries) this.saved.set(k, v);
  }

  peekChunk(cx: number, cy: number, cz: number): Chunk | undefined {
    return this.chunks.get(World.key(cx, cy, cz));
  }

  /** 없으면 생성(또는 저장본 로드)해서 돌려준다. 월드 높이 밖이면 undefined. */
  getChunk(cx: number, cy: number, cz: number): Chunk | undefined {
    if (cy < 0 || cy >= WORLD_HEIGHT_CHUNKS) return undefined;
    const key = World.key(cx, cy, cz);
    let chunk = this.chunks.get(key);
    if (chunk) return chunk;
    chunk = new Chunk(cx, cy, cz);
    const saved = this.saved.get(key);
    if (saved) {
      chunk.blocks.set(saved);
      chunk.recount();
    } else if (this.generator) {
      this.generator(chunk);
    } else {
      this.terrain.generate(chunk);
    }
    this.chunks.set(key, chunk);
    return chunk;
  }

  getBlock(x: number, y: number, z: number): number {
    if (y < 0 || y >= WORLD_HEIGHT) return Block.Air;
    const chunk = this.getChunk(x >> 4, y >> 4, z >> 4)!;
    return chunk.blocks[Chunk.index(x & 15, y & 15, z & 15)];
  }

  isSolid(x: number, y: number, z: number): boolean {
    return BLOCK_SOLID[this.getBlock(x, y, z)] === 1;
  }

  /** 블록을 바꾸고, 영향받는 청크(경계/대각선 이웃 포함)를 dirty 처리한다. */
  setBlock(x: number, y: number, z: number, id: number): boolean {
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    const cx = x >> 4;
    const cy = y >> 4;
    const cz = z >> 4;
    const chunk = this.getChunk(cx, cy, cz)!;
    const lx = x & 15;
    const ly = y & 15;
    const lz = z & 15;
    if (chunk.get(lx, ly, lz) === id) return false;
    chunk.set(lx, ly, lz, id);
    this.modified.add(chunk);

    for (const dy of borderOffsets(ly)) {
      for (const dz of borderOffsets(lz)) {
        for (const dx of borderOffsets(lx)) {
          const n = dx === 0 && dy === 0 && dz === 0 ? chunk : this.peekChunk(cx + dx, cy + dy, cz + dz);
          if (n) this.onChunkDirty?.(n);
        }
      }
    }
    return true;
  }

  /** 마지막 호출 이후 수정된 청크들을 돌려주고 비운다 (저장용). */
  takeModified(): Chunk[] {
    const list = [...this.modified];
    this.modified = new Set();
    return list;
  }
}
