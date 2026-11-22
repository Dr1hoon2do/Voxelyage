/**
 * 닻 그리기: 닻 모델(대·스톡·두 팔)과 배의 닻 블록에서 닻까지 이어진 닻줄.
 * 줄이 느슨하면 아래로 늘어지고(현수선 비슷하게), 팽팽하면 곧게 편다.
 */
import * as THREE from 'three';
import type { Anchor } from '../../shared/ships/anchors';
import type { ShipViews } from './shipView';

const IRON = new THREE.MeshBasicMaterial({ color: 0x4a5560 });
const IRON_DARK = new THREE.MeshBasicMaterial({ color: 0x353e47 });
const ROPE = new THREE.LineBasicMaterial({ color: 0xa8935f });
const SEGMENTS = 14;

/** 닻 한 개의 모양: 아래가 발톱, 위가 고리. 원점은 닻 몸체의 중심 */
function buildModel(): THREE.Group {
  const g = new THREE.Group();
  const shank = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.3, 0.14), IRON);
  shank.position.y = 0.35;
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.85), IRON_DARK); // 스톡: 팔과 직각
  stock.position.y = 0.9;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 6, 10), IRON_DARK);
  ring.position.y = 1.08;
  g.add(shank, stock, ring);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.11), IRON);
    arm.position.set(side * 0.22, -0.3, 0);
    arm.rotation.z = side * 0.55; // 위로 휘어 오른 팔
    const fluke = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.07), IRON_DARK);
    fluke.position.set(side * 0.46, -0.12, 0);
    fluke.rotation.z = side * 0.55;
    g.add(arm, fluke);
  }
  return g;
}

interface View {
  model: THREE.Group;
  rope: THREE.Line;
}

export class AnchorViews {
  private readonly views = new Map<number, View>();
  private readonly tmp = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {}

  update(anchors: readonly Anchor[], ships: ShipViews, shipById: (id: number) => import('../../shared/ships/ship').Ship | undefined): void {
    const live = new Set<number>();
    for (const an of anchors) {
      const ship = shipById(an.ship);
      const grp = ship && ships.groupOf(ship);
      if (!grp) continue;
      live.add(an.id);
      let v = this.views.get(an.id);
      if (!v) {
        v = this.create();
        this.views.set(an.id, v);
      }
      // 닻줄이 배에 매인 곳(닻 블록 칸 중심)의 월드 위치
      this.a.set(an.lx, an.ly, an.lz);
      grp.localToWorld(this.a);
      v.model.position.set(an.x, an.y, an.z);
      v.model.rotation.y = Math.atan2(this.a.x - an.x, this.a.z - an.z); // 배 쪽으로 팔이 벌어진다
      v.model.visible = true;
      // 줄: 닻 고리에서 배까지. 느슨하면 아래로 처진다
      this.b.set(an.x, an.y + 1.1, an.z);
      const d = this.a.distanceTo(this.b);
      const slack = Math.max(0, an.length - d);
      const sag = Math.min(5, 0.5 * Math.sqrt(slack * Math.max(d, 1)));
      const pos = v.rope.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i <= SEGMENTS; i++) {
        const t = i / SEGMENTS;
        this.tmp.lerpVectors(this.a, this.b, t);
        pos.setXYZ(i, this.tmp.x, this.tmp.y - sag * 4 * t * (1 - t), this.tmp.z);
      }
      pos.needsUpdate = true;
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.dispose(v);
      this.views.delete(id);
    }
  }

  private create(): View {
    const model = buildModel();
    const geo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: SEGMENTS + 1 }, () => new THREE.Vector3()));
    const rope = new THREE.Line(geo, ROPE);
    rope.frustumCulled = false;
    this.scene.add(model, rope);
    return { model, rope };
  }

  private dispose(v: View): void {
    this.scene.remove(v.model, v.rope);
    v.rope.geometry.dispose();
  }

  disposeAll(): void {
    for (const v of this.views.values()) this.dispose(v);
    this.views.clear();
  }
}
