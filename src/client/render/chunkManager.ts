/**
 * ChunkManager — 플레이어 주변 청크를 생성·메싱·해제한다 (대구멍 강하의 World.stream/plan/pump 와 같은 방식).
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

export class ChunkManager {
  private readonly entries = new Map<number, Entry>();
  private genQ: Job[] = [];
  private meshQ: Job[] = [];
  private viewH = 4;
  private viewV = 2;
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

  setViewDistance(h: number, v: number): void {
    this.viewH = h;
    this.viewV = v;
    this.centerKey = '';
  }

  /** 선체 안에서는 그 안으로 비치는 물을 숨긴다 */
  setWaterVisible(on: boolean): void {
    if (on === this.waterVisible) return;
    this.waterVisible = on;
    for (const e of this.entries.values()) if (e.water) e.water.visible = on;
  }

  /** 매 프레임: 플레이어가 다른 청크로 넘어가면 계획을 다시 세우고, 주어진 시간만큼 처리 */
  stream(px: number, py: number, pz: number, budgetMs: number): void {
    const cx = Math.floor(px) >> 4, cy = Math.floor(py) >> 4, cz = Math.floor(pz) >> 4;
    const ck = `${cx},${cy},${cz}`;
    if (ck !== this.centerKey) {
      this.centerKey = ck;
      this.plan(cx, cy, cz);
    }
    this.remeshTouched(12);
    this.pump(budgetMs);
  }

  private plan(pcx: number, pcy: number, pcz: number): void {
    const RH = this.viewH, RV = this.viewV;
    const chunks = this.world.chunks;
    const genQ: Job[] = [], meshQ: Job[] = [];
    for (let dy = -RV - 1; dy <= RV + 1; dy++)
      for (let dz = -RH - 1; dz <= RH + 1; dz++)
        for (let dx = -RH - 1; dx <= RH + 1; dx++) {
          const cx = pcx + dx, cy = pcy + dy, cz = pcz + dz;
          if (cy < 0 || cy >= WORLD_HEIGHT_CHUNKS) continue;
          const k = chunkKey(cx, cy, cz);
          const c = chunks.get(k);
          const d2 = dx * dx + dz * dz + dy * dy * 1.6;
          if (!c) genQ.push({ cx, cy, cz, k, d2 });
          if (Math.abs(dx) <= RH && Math.abs(dy) <= RV && Math.abs(dz) <= RH && (!c || !this.entries.has(k))) meshQ.push({ cx, cy, cz, k, d2 });
        }
    genQ.sort((a, b) => a.d2 - b.d2);
    meshQ.sort((a, b) => a.d2 - b.d2);
    this.genQ = genQ;
    this.meshQ = meshQ;
    // 멀어진 청크는 메모리에서 내린다 (수정된 것은 world.saved 에 보관)
    for (const c of [...chunks.values()]) {
      if (Math.abs(c.cx - pcx) > RH + 3 || Math.abs(c.cy - pcy) > RV + 3 || Math.abs(c.cz - pcz) > RH + 3) {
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
