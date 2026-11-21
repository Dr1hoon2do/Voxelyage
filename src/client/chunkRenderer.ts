import * as THREE from 'three';
import { CHUNK_SIZE, WORLD_HEIGHT_CHUNKS } from '../shared/constants';
import { meshChunk } from '../shared/mesher';
import { World } from '../shared/world';

interface Wanted {
  key: string;
  cx: number;
  cy: number;
  cz: number;
}

/** 플레이어 주변 청크를 시간 예산 내에서 메싱하고, 멀어진 청크의 메시를 해제한다. */
export class ChunkRenderer {
  readonly material = new THREE.MeshBasicMaterial({ vertexColors: true });
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly built = new Set<string>();
  private readonly dirty = new Set<string>();
  private wanted: Wanted[] = [];
  private lastCx = NaN;
  private lastCz = NaN;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: World,
    readonly radius = 7,
  ) {
    world.onChunkDirty = (c) => this.dirty.add(World.key(c.cx, c.cy, c.cz));
  }

  get meshCount(): number {
    return this.meshes.size;
  }

  get pending(): number {
    let n = 0;
    for (const w of this.wanted) if (!this.built.has(w.key)) n++;
    return n;
  }

  update(px: number, pz: number, budgetMs: number): void {
    const cx = Math.floor(px / CHUNK_SIZE);
    const cz = Math.floor(pz / CHUNK_SIZE);
    if (cx !== this.lastCx || cz !== this.lastCz) {
      this.lastCx = cx;
      this.lastCz = cz;
      this.rebuildWanted(cx, cz);
    }

    // 편집된 청크는 예산과 무관하게 즉시 다시 메싱 (체감 지연 방지)
    let n = 0;
    for (const key of this.dirty) {
      this.dirty.delete(key);
      if (!this.built.has(key)) continue;
      const [x, y, z] = key.split(',').map(Number);
      this.build(key, x, y, z);
      if (++n >= 16) break;
    }

    const t0 = performance.now();
    for (const w of this.wanted) {
      if (this.built.has(w.key)) continue;
      this.build(w.key, w.cx, w.cy, w.cz);
      if (performance.now() - t0 > budgetMs) break;
    }
  }

  private rebuildWanted(cx: number, cz: number): void {
    const r = this.radius;
    const list: (Wanted & { d: number })[] = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = dx * dx + dz * dz;
        if (d > r * r) continue;
        for (let cy = 0; cy < WORLD_HEIGHT_CHUNKS; cy++) {
          list.push({ key: World.key(cx + dx, cy, cz + dz), cx: cx + dx, cy, cz: cz + dz, d });
        }
      }
    }
    list.sort((a, b) => a.d - b.d);
    this.wanted = list;

    // 충분히 멀어진 청크의 메시 해제 (블록 데이터는 유지)
    const limit = (r + 2) * (r + 2);
    for (const key of [...this.built]) {
      const [x, , z] = key.split(',').map(Number);
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz > limit) {
        this.removeMesh(key);
        this.built.delete(key);
      }
    }
  }

  private build(key: string, cx: number, cy: number, cz: number): void {
    const chunk = this.world.getChunk(cx, cy, cz);
    if (!chunk) return;
    this.built.add(key);

    if (chunk.solidCount === 0) {
      this.removeMesh(key);
      return;
    }
    const data = meshChunk(this.world, chunk);
    if (data.indices.length === 0) {
      this.removeMesh(key);
      return;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));

    const mesh = this.meshes.get(key);
    if (mesh) {
      mesh.geometry.dispose();
      mesh.geometry = geo;
    } else {
      const m = new THREE.Mesh(geo, this.material);
      m.position.set(cx * CHUNK_SIZE, cy * CHUNK_SIZE, cz * CHUNK_SIZE);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.scene.add(m);
      this.meshes.set(key, m);
    }
  }

  private removeMesh(key: string): void {
    const mesh = this.meshes.get(key);
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    this.meshes.delete(key);
  }
}
