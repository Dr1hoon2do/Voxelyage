/**
 * 바퀴 엔티티: 구조물의 바퀴 블록을 선체 메시에서 빼고 따로 그려서, 굴러간 거리만큼 차축을 중심으로 돌려 보여 준다.
 * 물리는 가볍게 고정된 둥근 충돌이고(shipBodies), 돌아가는 것은 화면뿐이다.
 */
import * as THREE from 'three';
import { BLOCK_MODEL, facingOf } from '../../shared/world/blockmodels';
import type { Ship } from '../../shared/ships/ship';
import { PART_OF, WHEEL_SPEC } from '../../shared/world/woods';

const matCache = new Map<number, THREE.MeshBasicMaterial>();
function colorMat(r: number, g: number, b: number): THREE.MeshBasicMaterial {
  const key = ((r * 255) | 0) * 65536 + ((g * 255) | 0) * 256 + ((b * 255) | 0);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r * 0.9, g * 0.9, b * 0.9, THREE.LinearSRGBColorSpace) });
    matCache.set(key, m);
  }
  return m;
}

interface Wheel {
  pivot: THREE.Group;
  /** 쌓인 회전각 (rad) */
  angle: number;
}

export class WheelViews {
  private readonly wheels = new Map<string, Wheel>();
  private readonly root = new THREE.Group();

  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
  }

  update(ship: Ship, dt: number): void {
    const seen = new Set<string>();
    const R = ship.R;
    for (let i = 0; i < ship.wheels.length; i += 3) {
      const x = ship.wheels[i], y = ship.wheels[i + 1], z = ship.wheels[i + 2];
      const id = ship.body.getBlock(x, y, z);
      const model = BLOCK_MODEL[id];
      if (!model) continue;
      const key = `${x},${y},${z},${id}`;
      seen.add(key);
      const f = facingOf(id);
      const spec = WHEEL_SPEC[PART_OF[id]?.size ?? 1];
      // 차축 자리 (칸 안): 붙는 쪽 끝의 판 중심. 북 남쪽 끝(z .906), 동 서쪽 끝(x .094), 남 북쪽 끝(z .094), 서 동쪽 끝(x .906)
      const px = f === 1 ? 0.094 : f === 3 ? 0.906 : 0.5, pz = f === 0 ? 0.906 : f === 2 ? 0.094 : 0.5;
      let w = this.wheels.get(key);
      if (!w) {
        const pivot = new THREE.Group();
        for (const b of model) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry((b.x1 - b.x0) / 16, (b.y1 - b.y0) / 16, (b.z1 - b.z0) / 16), colorMat(b.rgb[0], b.rgb[1], b.rgb[2]));
          mesh.position.set((b.x0 + b.x1) / 32 - px, (b.y0 + b.y1) / 32 - spec.a, (b.z0 + b.z1) / 32 - pz);
          pivot.add(mesh);
        }
        this.root.add(pivot);
        w = { pivot, angle: 0 };
        this.wheels.set(key, w);
      }
      w.pivot.position.set(x + px, y + spec.a, z + pz);
      // 구르는 속도: 몸체 속도를 로컬 축으로 옮겨, 바퀴가 구르는 방향 성분 / 반지름
      const axisX = f % 2 === 1; // 동 서쪽 바퀴는 축이 x
      const lvx = ship.vx * R[0] + ship.vy * R[3] + ship.vz * R[6]; // 월드 속도의 로컬 x 성분
      const lvz = ship.vx * R[2] + ship.vy * R[5] + ship.vz * R[8];
      if (ship.wheelGround[i / 3]) w.angle += (axisX ? lvz : -lvx) / spec.R * dt; // 땅에 닿은 바퀴만 돈다 (뒤집히거나 떠 있으면 안 돈다)
      // 부호: x 축 바퀴는 +z 로 가면 +x 회전, z 축 바퀴는 +x 로 가면 -z 회전 (바닥에 닿은 점이 서도록)
      w.pivot.rotation.set(axisX ? w.angle : 0, 0, axisX ? 0 : w.angle);
    }
    for (const [k, w] of this.wheels) {
      if (seen.has(k)) continue;
      this.root.remove(w.pivot);
      this.wheels.delete(k);
    }
  }

  dispose(): void {
    this.wheels.clear();
    this.root.removeFromParent();
  }
}
