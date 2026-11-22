/**
 * 노 엔티티: 뱃전의 노 블록마다 노걸이에서 바깥 아래로 뻗은 노를 그린다.
 * 젓는 명령(oarCmd)이 있으면 노걸이를 축으로 앞뒤로 휘두르고, 없으면 가만히 물에 담겨 있다.
 */
import * as THREE from 'three';
import { CONFIG } from '../../shared/core/config';
import type { Ship } from '../../shared/ships/ship';

const WOOD = new THREE.MeshBasicMaterial({ color: 0x9a6b3a });
const BLADE = new THREE.MeshBasicMaterial({ color: 0xc8975a });
const LOCK = new THREE.MeshBasicMaterial({ color: 0x3b2a18 });
const SHAFT_GEO = new THREE.BoxGeometry(1, 0.08, 0.08);
const BLADE_GEO = new THREE.BoxGeometry(0.85, 0.05, 0.3);
const LOCK_GEO = new THREE.BoxGeometry(0.16, 0.2, 0.16);
const STROKE_RATE = 4.2; // 젓는 속도 (rad/s)
const SWING = 0.55; // 휘두르는 폭 (rad)

interface Oar {
  root: THREE.Group;
  phase: number;
  swing: number;
}

export class OarViews {
  private readonly oars = new Map<string, Oar>();
  private readonly root = new THREE.Group();

  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
  }

  update(ship: Ship, dt: number): void {
    const seen = new Set<string>();
    const C = CONFIG.ship.oar;
    for (let i = 0; i < ship.oars.length; i += 3) {
      const x = ship.oars[i], y = ship.oars[i + 1], z = ship.oars[i + 2];
      const key = `${x},${y},${z}`;
      seen.add(key);
      const side = ship.oarSide(x);
      let o = this.oars.get(key);
      if (!o) {
        o = this.create(side, C.reach, C.depth);
        this.root.add(o.root);
        this.oars.set(key, o);
      }
      const cmd = ship.oarCmd[i / 3];
      if (cmd !== 0) o.phase += cmd * STROKE_RATE * dt;
      // 젓는 중이면 앞뒤로 휘두르고, 멈추면 가운데로 돌아온다
      const target = cmd !== 0 ? Math.sin(o.phase) * SWING : 0;
      o.swing += (target - o.swing) * Math.min(1, dt * 12);
      o.root.position.set(x + 0.5 + side * 0.5, y + 0.65, z + 0.5);
      // 바깥이 +x 가 되게 (좌현은 반 바퀴). 앞(선수=-z) 쪽으로 휘두르는 방향이 양쪽 같도록 부호를 맞춘다
      o.root.rotation.y = (side > 0 ? 0 : Math.PI) + side * o.swing;
    }
    for (const [k, o] of this.oars) {
      if (seen.has(k)) continue;
      this.root.remove(o.root);
      this.oars.delete(k);
    }
  }

  /** 노걸이(원점)에서 안쪽 손잡이부터 바깥 아래 날까지. +x = 뱃전 바깥 */
  private create(side: number, reach: number, depth: number): Oar {
    void side;
    const root = new THREE.Group();
    const out = reach - 0.5; // 노걸이에서 날까지 바깥으로
    const drop = depth + 0.15; // 노걸이에서 날까지 아래로
    const len = Math.hypot(out, drop);
    const pitch = -Math.atan2(drop, out);
    const shaft = new THREE.Group();
    shaft.rotation.z = pitch;
    const inboard = 0.9;
    const total = len + inboard + 0.3;
    const bar = new THREE.Mesh(SHAFT_GEO, WOOD);
    bar.scale.x = total;
    bar.position.x = (total - inboard * 2) / 2 - 0.15; // 손잡이(-inboard)에서 날 끝(+len+0.3)까지
    const blade = new THREE.Mesh(BLADE_GEO, BLADE);
    blade.position.x = len + 0.05;
    shaft.add(bar, blade);
    const lock = new THREE.Mesh(LOCK_GEO, LOCK);
    root.add(shaft, lock);
    return { root, phase: 0, swing: 0 };
  }

  dispose(): void {
    this.oars.clear();
    this.root.removeFromParent();
  }
}
