/**
 * ShipViews — 선박을 그린다.
 * 선체는 월드와 같은 메서로 청크 단위 메시를 만들고, 한 덩어리(Group)로 포즈를 따라 움직인다.
 * 포즈는 직전 틱과 현재 틱 사이를 보간해 고정 틱(60Hz)보다 높은 프레임에서도 부드럽다.
 * 선체 안쪽(건조 영역)에는 깊이만 쓰는 마스크를 두어 그 부분의 바닷물이 그려지지 않게 한다.
 */
import * as THREE from 'three';
import { BLOCK_HIDDEN } from '../../shared/world/blocks';
import { meshChunk } from '../../shared/world/mesher';
import type { RopeKind } from '../../shared/ships/sailRig';
import { OarViews } from './oarView';
import { WheelViews } from './wheelView';
import { SailViews } from './sailView';
import type { Ship } from '../../shared/ships/ship';
import type { Sim } from '../../shared/sim';
import { toGeometry } from './chunkManager';

interface View {
  ship: Ship;
  group: THREE.Group;
  meshes: Map<number, THREE.Mesh>;
  mask: THREE.Mesh | null;
  maskVersion: number;
  initialised: boolean;
  sails: SailViews;
  oars: OarViews;
  wheels: WheelViews;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const off = new THREE.Vector3();

/** 건조 영역을 면 컬링한 단순 상자 덩어리 (위치만) */
function buildMask(ship: Ship): THREE.BufferGeometry | null {
  if (ship.dryCount === 0) return null;
  const [W, H, D] = ship.dryDim;
  const [mx, my, mz] = ship.dryMin;
  const at = (i: number, j: number, k: number) => i >= 0 && j >= 0 && k >= 0 && i < W && j < H && k < D && ship.dry[i + W * (k + D * j)] === 1;
  const P: number[] = [], I: number[] = [];
  const faces = [
    [1, 0, 0, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
    [-1, 0, 0, [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [0, 1, 0, [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
    [0, -1, 0, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [0, 0, 1, [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]],
    [0, 0, -1, [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
  ] as const;
  let nv = 0;
  for (let j = 0; j < H; j++)
    for (let k = 0; k < D; k++)
      for (let i = 0; i < W; i++) {
        if (!at(i, j, k)) continue;
        for (const [dx, dy, dz, quad] of faces) {
          if (at(i + dx, j + dy, k + dz)) continue;
          for (const v of quad) P.push(mx + i + v[0], my + j + v[1], mz + k + v[2]);
          I.push(nv, nv + 1, nv + 2, nv, nv + 2, nv + 3);
          nv += 4;
        }
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  return g;
}

export class ShipViews {
  private readonly views = new Map<number, View>();
  private lastT = performance.now();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly mats: { solid: THREE.Material; mask: THREE.Material },
  ) {}

  /** 매 프레임. alpha = 틱 사이 보간 비율 */
  update(sim: Sim, alpha: number, holding?: { ship: number; group: number; kind: RopeKind }): void {
    const live = new Set<number>();
    const wind = sim.wind();
    const ws = sim.windSpeed();
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    for (const ship of sim.ships) {
      live.add(ship.id);
      let v = this.views.get(ship.id);
      if (!v) {
        const group = new THREE.Group();
        this.scene.add(group);
        v = { ship, group, meshes: new Map(), mask: null, maskVersion: -1, initialised: false, sails: new SailViews(group), oars: new OarViews(group), wheels: new WheelViews(group) };
        this.views.set(ship.id, v);
      }
      v.ship = ship;
      this.syncMeshes(v);
      this.syncMask(v);
      // 보간된 포즈: 월드 점 = pos + R·(로컬 - COM) 이므로 그룹은 R 과 (pos - R·COM) 로 둔다
      qa.set(ship.pq.x, ship.pq.y, ship.pq.z, ship.pq.w);
      qb.set(ship.q.x, ship.q.y, ship.q.z, ship.q.w);
      v.group.quaternion.copy(qa.slerp(qb, alpha));
      off.set(ship.comX, ship.comY, ship.comZ).applyQuaternion(v.group.quaternion);
      v.group.position.set(
        ship.px + (ship.x - ship.px) * alpha - off.x,
        ship.py + (ship.y - ship.py) * alpha - off.y,
        ship.pz + (ship.z - ship.pz) * alpha - off.z,
      );
      v.group.updateMatrixWorld(true);
      v.oars.update(ship, dt);
      v.wheels.update(ship, dt);
      v.sails.update(ship, wind.x * ws, wind.z * ws, holding && holding.ship === ship.id ? holding : undefined);
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.disposeView(v);
      this.views.delete(id);
    }
  }

  /** 선박 로컬 상자(칸 하나)를 월드에 둔 변환: 조준 상자 표시용 */
  groupOf(ship: Ship): THREE.Group | undefined {
    return this.views.get(ship.id)?.group;
  }

  private syncMeshes(v: View): void {
    const body = v.ship.body;
    if (!v.initialised) {
      v.initialised = true;
      for (const c of body.chunks.values()) body.touched.add(c);
    }
    if (body.touched.size === 0) return;
    for (const c of body.touched) {
      const old = v.meshes.get(c.k);
      if (old) {
        v.group.remove(old);
        old.geometry.dispose();
        v.meshes.delete(c.k);
      }
      const m = meshChunk(body, c, BLOCK_HIDDEN); // 돛·풍향계는 엔티티로 따로 그린다
      if (!m.solid) continue;
      const mesh = new THREE.Mesh(toGeometry(m.solid), this.mats.solid);
      mesh.position.set(c.cx * 16, c.cy * 16, c.cz * 16);
      v.group.add(mesh);
      v.meshes.set(c.k, mesh);
    }
    body.touched.clear();
  }

  private syncMask(v: View): void {
    if (v.maskVersion === v.ship.dryVersion) return;
    v.maskVersion = v.ship.dryVersion;
    if (v.mask) {
      v.group.remove(v.mask);
      v.mask.geometry.dispose();
      v.mask = null;
    }
    const g = buildMask(v.ship);
    if (!g) return;
    v.mask = new THREE.Mesh(g, this.mats.mask);
    v.mask.renderOrder = 1; // 불투명 물체 다음, 물 이전
    v.mask.frustumCulled = false;
    v.group.add(v.mask);
  }

  private disposeView(v: View): void {
    v.sails.dispose();
    v.oars.dispose();
    v.wheels.dispose();
    for (const m of v.meshes.values()) m.geometry.dispose();
    v.mask?.geometry.dispose();
    this.scene.remove(v.group);
  }

  disposeAll(): void {
    for (const v of this.views.values()) this.disposeView(v);
    this.views.clear();
  }
}
