import { BLOCK_SOLID } from './blocks';
import { CHUNK_SIZE, CHUNK_VOLUME } from './constants';

export class Chunk {
  readonly blocks = new Uint8Array(CHUNK_VOLUME);
  /** 고체 블록 수 (0이면 메싱 생략) */
  solidCount = 0;

  constructor(
    readonly cx: number,
    readonly cy: number,
    readonly cz: number,
  ) {}

  static index(x: number, y: number, z: number): number {
    return (y * CHUNK_SIZE + z) * CHUNK_SIZE + x;
  }

  get(x: number, y: number, z: number): number {
    return this.blocks[Chunk.index(x, y, z)];
  }

  set(x: number, y: number, z: number, id: number): void {
    const i = Chunk.index(x, y, z);
    const old = this.blocks[i];
    if (old === id) return;
    this.solidCount += BLOCK_SOLID[id] - BLOCK_SOLID[old];
    this.blocks[i] = id;
  }

  recount(): void {
    let n = 0;
    for (let i = 0; i < CHUNK_VOLUME; i++) n += BLOCK_SOLID[this.blocks[i]];
    this.solidCount = n;
  }
}
