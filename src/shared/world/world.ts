/**
 * Chunk — 16×16×16 블록. Uint8Array 하나에 저장 (인덱스 = lx + lz*16 + ly*256).
 * World — 청크 보관, 블록 읽기/쓰기, 변경 추적(dirty = 저장, touched = 다시 메싱).
 * 월드 본체와 선박 몸체(로컬 복셀)가 같은 클래스를 쓴다.
 */
import type { BlockState } from './blockStates';
import { Block, BLOCK_SOLID } from './blocks';
import { isLightSource } from './lampLight';
import { CHUNK_VOLUME, WORLD_HEIGHT, WORLD_HEIGHT_CHUNKS, crackStage } from '../core/constants';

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

  /** 블록별 누적 피해 (0~1, 1 = 파괴). 피해가 생긴 청크에만 만들어진다 (같은 인덱스 규칙) */
  damage: Float32Array | null = null;

  /** 이 청크 안의 광원 중심 목록 캐시 (lampLight.ts). 광원 블록이 바뀌면 비운다 */
  lamps: number[] | null = null;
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
  readonly savedDamage = new Map<number, Float32Array>(); // 언로드됐거나 세이브에서 읽은 피해
  readonly damageDirty = new Set<number>();
  readonly touched = new Set<Chunk>(); // 다시 메싱할 청크
  /** 내용물이 있는 블록의 상태 (칸 좌표 'x,y,z' → 상태). 블록 피해처럼 블록과 함께 옮겨 다닌다 */
  readonly states = new Map<string, BlockState>();
  /** 플레이어가 놓은 자연물 블록('x,y,z'): 송진처럼 자연 생성에서만 나오는 드랍을 막는 표시. 블록이 바뀌면 지워진다 */
  readonly placed = new Set<string>();
  onBlockChange: ((x: number, y: number, z: number, oldId: number, newId: number) => void) | null = null;
  /** 블록이 바뀔 때마다 알림을 받는 곳 (멀티플레이 호스트가 바뀐 블록을 접속자에게 전한다) */
  readonly watchers: ((x: number, y: number, z: number, newId: number) => void)[] = [];
  /** 블록의 누적 피해가 바뀔 때마다 알림을 받는 곳 (호스트가 다른 사람의 채굴 균열을 접속자에게 전한다) */
  readonly damageWatchers: ((x: number, y: number, z: number, total: number) => void)[] = [];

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
    const dmg = this.savedDamage.get(k);
    if (dmg) c.damage = dmg; // 저장됐던 누적 피해를 되살린다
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
    if (this.placed.size) this.placed.delete(`${x},${y},${z}`);
    if (c.damage && c.damage[i] !== 0) {
      c.damage[i] = 0; // 블록이 바뀌면 피해는 사라진다
      this.damageDirty.add(c.k);
      for (const w of this.damageWatchers) w(x, y, z, 0);
    }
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
    if (isLightSource(old) || isLightSource(id)) {
      // 광원이 바뀌면 이 청크의 목록을 비우고, 빛이 닿는 이웃 청크도 다시 그린다
      c.lamps = null;
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) add(dx, dy, dz);
    }
    this.onBlockChange?.(x, y, z, old, id);
    for (const w of this.watchers) w(x, y, z, id);
    return true;
  }

  /* ---------------- 블록 상태 ---------------- */
  stateAt(x: number, y: number, z: number): BlockState | undefined {
    return this.states.get(`${x},${y},${z}`);
  }
  setState(x: number, y: number, z: number, s: BlockState): void {
    this.states.set(`${x},${y},${z}`, s);
  }
  takeState(x: number, y: number, z: number): BlockState | undefined {
    const k = `${x},${y},${z}`;
    const s = this.states.get(k);
    this.states.delete(k);
    return s;
  }
  /** 칸의 상태를 다른 World 의 칸으로 옮긴다 (블록을 옮길 때 피해와 함께 부른다) */
  moveState(x: number, y: number, z: number, to: World, tx: number, ty: number, tz: number): void {
    const s = this.takeState(x, y, z);
    if (s) to.setState(tx, ty, tz, s);
  }

  /* ---------------- 피해 누적 ---------------- */
  getDamage(x: number, y: number, z: number): number {
    const c = this.chunks.get(chunkKey(x >> 4, y >> 4, z >> 4));
    return c?.damage ? c.damage[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)] : 0;
  }

  /** 피해를 더하고 합계를 돌려준다 (1 이상이면 부서져야 한다). 균열 단계가 바뀌면 다시 그리도록 touched 에 넣는다 */
  addDamage(x: number, y: number, z: number, amount: number): number {
    const c = this.chunks.get(chunkKey(x >> 4, y >> 4, z >> 4));
    if (!c || amount <= 0) return 0;
    if (!c.damage) c.damage = new Float32Array(CHUNK_VOLUME);
    const i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
    const before = c.damage[i];
    const after = before + amount;
    c.damage[i] = after;
    this.damageDirty.add(c.k);
    if (crackStage(after) !== crackStage(before)) this.touched.add(c);
    for (const w of this.damageWatchers) w(x, y, z, after);
    return after;
  }

  /** 누적 피해를 그 값으로 맞춘다 (접속자가 호스트가 알려 준 값을 받아들일 때) */
  setDamage(x: number, y: number, z: number, total: number): void {
    const c = this.chunks.get(chunkKey(x >> 4, y >> 4, z >> 4));
    if (!c) return;
    if (!c.damage) {
      if (total <= 0) return;
      c.damage = new Float32Array(CHUNK_VOLUME);
    }
    const i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
    const before = c.damage[i];
    if (before === total) return;
    c.damage[i] = total;
    this.damageDirty.add(c.k);
    if (crackStage(total) !== crackStage(before)) this.touched.add(c);
  }

  /** 블록의 누적 피해를 모두 지운다 (수리). 지울 것이 있었으면 true */
  repairDamage(x: number, y: number, z: number): boolean {
    const c = this.chunks.get(chunkKey(x >> 4, y >> 4, z >> 4));
    if (!c?.damage) return false;
    const i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
    if (c.damage[i] <= 0) return false;
    c.damage[i] = 0;
    this.damageDirty.add(c.k);
    this.touched.add(c);
    for (const w of this.damageWatchers) w(x, y, z, 0);
    return true;
  }

  /** 저장할 피해 [키, 배열] (피해가 전혀 없으면 null = 기록 삭제) */
  takeDamageDirty(): [number, Float32Array | null][] {
    const out: [number, Float32Array | null][] = [];
    for (const k of this.damageDirty) {
      const d = this.chunks.get(k)?.damage ?? this.savedDamage.get(k);
      out.push([k, d && d.some((v) => v > 0) ? d : null]);
    }
    this.damageDirty.clear();
    return out;
  }

  loadSavedDamage(entries: Iterable<[number, Float32Array]>): void {
    for (const [k, d] of entries) this.savedDamage.set(k, d);
  }

  /** 청크를 메모리에서 내린다. 수정된 청크는 saved 에 보관 */
  unload(c: Chunk): void {
    if (c.damage) this.savedDamage.set(c.k, c.damage);
    if (c.modified) this.saved.set(c.k, c.data);
    this.chunks.delete(c.k);
  }

  /** 바뀐 적이 있는 모든 청크 (내려 둔 것 포함). 새로 접속한 사람에게 지금 지형을 맞춰 줄 때 쓴다 */
  modifiedChunks(): [number, Uint8Array][] {
    const m = new Map(this.saved);
    for (const c of this.chunks.values()) if (c.modified) m.set(c.k, c.data);
    return [...m];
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
