/**
 * ChunkManager — 플레이어 주변 청크를 생성·메싱·해제한다 (대구멍 강하의 World.stream/plan/pump 와 같은 방식).
 * 범위는 수평(x, z) 반경으로만 정한다: 높이는 가리지 않고 월드 높이 전체의 기둥을 불러와서, 높은 곳에서 멀리 땅바닥이나 바다 밑바닥이 비어 보이지 않는다.
 * 여섯 이웃이 모두 있어야 경계 면과 AO 를 정확히 그릴 수 있어서, 이웃이 준비된 청크부터 시간 예산 안에서 메싱한다.
 */
import * as THREE from 'three';
import { WORLD_HEIGHT_CHUNKS } from '../../shared/core/constants';
import { meshChunk, type MeshOut } from '../../shared/world/mesher';
import { NB6, chunkKey, type Chunk, type World } from '../../shared/world/world';

interface Entry {
  solid: THREE.Mesh | null;
  water: THREE.Mesh | null;
}

interface Job {
  cx: number;
  cy: number;
  cz: number;
  k: number;
  d2: number;
}

export function toGeometry(m: MeshOut): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
  if (m.uvs) g.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
  g.setAttribute('glow', new THREE.BufferAttribute(m.glow ?? new Float32Array(m.positions.length / 3), 1));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.computeBoundingSphere();
  return g;
}

/** 접속한 사람 둘레로 불러 두는 청크 반경 */
const KEEP_R = 3;

export class ChunkManager {
  private readonly entries = new Map<number, Entry>();
  private genQ: Job[] = [];
  private meshQ: Job[] = [];
  private viewH = 4;
  /** 이 화면이 그리지는 않지만 세계를 불러 두어야 하는 자리들 (방장 세계에 접속한 다른 플레이어) */
  private extra: () => { x: number; z: number }[] = () => [];
  private centerKey = '';
  private waterVisible = true;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: World,
    private readonly mats: { solid: THREE.Material; water: THREE.Material },
  ) {}

  get pending(): number {
    return this.genQ.length + this.meshQ.length;
  }

  setExtraCenters(f: () => { x: number; z: number }[]): void {
    this.extra = f;
  }

  setViewDistance(h: number): void {
    this.viewH = h;
    this.centerKey = '';
  }

  /** 선체 안에서는 그 안으로 비치는 물을 숨긴다 */
  setWaterVisible(on: boolean): void {
    if (on === this.waterVisible) return;
    this.waterVisible = on;
    for (const e of this.entries.values()) if (e.water) e.water.visible = on;
  }

  /** 매 프레임: 플레이어가 다른 청크로 넘어가면 계획을 다시 세우고, 주어진 시간만큼 처리 */
  stream(px: number, pz: number, budgetMs: number): void {
    const cx = Math.floor(px) >> 4, cz = Math.floor(pz) >> 4;
    const others = this.extra().map((o) => ({ cx: Math.floor(o.x) >> 4, cz: Math.floor(o.z) >> 4 }));
    const ck = `${cx},${cz};${others.map((o) => `${o.cx},${o.cz}`).join(';')}`;
    if (ck !== this.centerKey) {
      this.centerKey = ck;
      this.plan(cx, cz, others);
    }
    this.remeshTouched(12);
    this.pump(budgetMs);
  }

  private plan(pcx: number, pcz: number, others: { cx: number; cz: number }[]): void {
    const RH = this.viewH;
    const chunks = this.world.chunks;
    const genQ: Job[] = [], meshQ: Job[] = [];
    for (let cy = 0; cy < WORLD_HEIGHT_CHUNKS; cy++)
      for (let dz = -RH - 1; dz <= RH + 1; dz++)
        for (let dx = -RH - 1; dx <= RH + 1; dx++) {
          const cx = pcx + dx, cz = pcz + dz;
          const k = chunkKey(cx, cy, cz);
          const c = chunks.get(k);
          const d2 = dx * dx + dz * dz + cy * 0.01;
          if (!c) genQ.push({ cx, cy, cz, k, d2 });
          if (Math.abs(dx) <= RH && Math.abs(dz) <= RH && (!c || !this.entries.has(k))) meshQ.push({ cx, cy, cz, k, d2 });
        }
    // 접속한 사람 둘레는 그리지 않고 불러만 둔다: 방장 세계의 물리가 그 사람의 발밑을 알아야 한다
    const queued = new Set(genQ.map((j) => j.k));
    for (const o of others)
      for (let cy = 0; cy < WORLD_HEIGHT_CHUNKS; cy++)
        for (let dz = -KEEP_R; dz <= KEEP_R; dz++)
          for (let dx = -KEEP_R; dx <= KEEP_R; dx++) {
            const cx = o.cx + dx, cz = o.cz + dz, k = chunkKey(cx, cy, cz);
            if (!chunks.has(k) && !queued.has(k) && queued.add(k)) genQ.push({ cx, cy, cz, k, d2: dx * dx + dz * dz - 100 });
          }
    genQ.sort((a, b) => a.d2 - b.d2);
    meshQ.sort((a, b) => a.d2 - b.d2);
    this.genQ = genQ;
    this.meshQ = meshQ;
    // 멀어진 청크는 메모리에서 내린다 (수정된 것은 world.saved 에 보관)
    for (const c of [...chunks.values()]) {
      const kept = others.some((o) => Math.abs(c.cx - o.cx) <= KEEP_R + 2 && Math.abs(c.cz - o.cz) <= KEEP_R + 2);
      if (!kept && (Math.abs(c.cx - pcx) > RH + 3 || Math.abs(c.cz - pcz) > RH + 3)) {
        this.dispose(c.k);
        this.world.unload(c);
      }
    }
  }

  private ready(j: Job): boolean {
    for (const [dx, dy, dz] of NB6) {
      const cy = j.cy + dy;
      if (cy < 0 || cy >= WORLD_HEIGHT_CHUNKS) continue;
      if (!this.world.chunks.has(chunkKey(j.cx + dx, cy, j.cz + dz))) return false;
    }
    return true;
  }

  private pump(ms: number): void {
    const t0 = performance.now();
    let guard = 0;
    const { meshQ, genQ } = this;
    while (performance.now() - t0 < ms && guard++ < 120) {
      let did = false;
      for (let i = 0; i < meshQ.length && i < 40; i++) {
        const j = meshQ[i];
        if (this.entries.has(j.k)) {
          meshQ.splice(i, 1);
          i--;
          continue;
        }
        const c = this.world.chunks.get(j.k);
        if (c && this.ready(j)) {
          this.build(c);
          meshQ.splice(i, 1);
          did = true;
          break;
        }
      }
      if (did) continue;
      if (genQ.length) {
        const g = genQ.shift()!;
        if (!this.world.chunks.has(g.k)) this.world.ensureChunk(g.cx, g.cy, g.cz);
        continue;
      }
      break;
    }
  }

  /** 블록이 바뀌어 다시 그려야 하는 청크 */
  private remeshTouched(max: number): void {
    let n = 0;
    for (const c of this.world.touched) {
      this.world.touched.delete(c);
      if (this.entries.has(c.k)) {
        this.build(c);
        if (++n >= max) break;
      }
    }
  }

  private build(c: Chunk): void {
    const m = meshChunk(this.world, c, undefined, true);
    this.dispose(c.k);
    const e: Entry = { solid: null, water: null };
    const place = (g: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(c.cx * 16, c.cy * 16, c.cz * 16);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.renderOrder = order;
      this.scene.add(mesh);
      return mesh;
    };
    if (m.solid) e.solid = place(toGeometry(m.solid), this.mats.solid, 0);
    if (m.water) {
      e.water = place(toGeometry(m.water), this.mats.water, 2);
      e.water.visible = this.waterVisible;
    }
    this.entries.set(c.k, e);
  }

  private dispose(k: number): void {
    const e = this.entries.get(k);
    if (!e) return;
    for (const m of [e.solid, e.water]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.entries.delete(k);
  }

  /** 로딩 화면용: 플레이어 주변 5×3×5 청크 중 그려진 비율 */
  loadedRatio(px: number, py: number, pz: number): number {
    const pcx = Math.floor(px) >> 4, pcy = Math.floor(py) >> 4, pcz = Math.floor(pz) >> 4;
    let need = 0, have = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -2; dz <= 2; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          const cy = pcy + dy;
          if (cy < 0 || cy >= WORLD_HEIGHT_CHUNKS) continue;
          need++;
          if (this.entries.has(chunkKey(pcx + dx, cy, pcz + dz))) have++;
        }
    return need ? have / need : 1;
  }

  disposeAll(): void {
    for (const k of [...this.entries.keys()]) this.dispose(k);
    this.genQ = [];
    this.meshQ = [];
    this.centerKey = '';
  }
}
