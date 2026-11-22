/**
 * NpcViews — NPC 를 복셀 사람 모양(다리·몸통·팔·머리·모자 상자)으로 그린다.
 * 위치와 방향은 시뮬레이션의 NPC 가 정한다. 배 위의 NPC 는 배의 자세를 따라간다.
 * 머리 위 직함은 일부러 그리지 않았다 (조준하면 HUD 가 이름을 알려 준다).
 */
import * as THREE from 'three';
import { NPC_KINDS } from '../../shared/npc/kinds';
import type { Npc } from '../../shared/npc/npc';
import type { Sim } from '../../shared/sim';

const BOX = new THREE.BoxGeometry(1, 1, 1);

function part(root: THREE.Group, color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color }));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  root.add(m);
  return m;
}

interface View {
  root: THREE.Group;
  arms: THREE.Mesh[];
  body: THREE.Group;
}

export class NpcViews {
  private readonly root = new THREE.Group();
  private readonly views = new Map<number, View>();

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  private make(n: Npc): View {
    const look = NPC_KINDS[n.kind]?.look ?? { skin: 0xd9a37a, shirt: 0x888888, pants: 0x444444 };
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    part(body, look.pants, 0.22, 0.75, 0.26, -0.13, 0.375, 0);
    part(body, look.pants, 0.22, 0.75, 0.26, 0.13, 0.375, 0);
    part(body, look.shirt, 0.5, 0.6, 0.28, 0, 1.05, 0);
    const armL = part(body, look.shirt, 0.16, 0.55, 0.18, -0.33, 1.05, 0);
    const armR = part(body, look.shirt, 0.16, 0.55, 0.18, 0.33, 1.05, 0);
    part(body, look.skin, 0.32, 0.32, 0.32, 0, 1.5, 0);
    if (look.hat !== undefined) {
      part(body, look.hat, 0.46, 0.06, 0.46, 0, 1.69, 0);
      part(body, look.hat, 0.3, 0.14, 0.3, 0, 1.76, 0);
    }
    this.root.add(root);
    return { root, arms: [armL, armR], body };
  }

  update(sim: Sim, time: number): void {
    const seen = new Set<number>();
    for (const n of sim.npcs.list) {
      seen.add(n.id);
      let v = this.views.get(n.id);
      if (!v) {
        v = this.make(n);
        this.views.set(n.id, v);
      }
      const w = sim.npcs.worldPos(n);
      v.root.position.set(w.x, w.y, w.z);
      // 방향: 월드 yaw (전방 = (−sin, −cos)). 배 위에서는 배의 방위를 더한다
      let yaw = n.yaw;
      if (n.ship) {
        const s = sim.getShip(n.ship);
        if (s) {
          const f = s.dirToWorld(-Math.sin(n.yaw), 0, -Math.cos(n.yaw), { x: 0, y: 0, z: 0 });
          yaw = Math.atan2(-f.x, -f.z);
        }
      }
      v.root.rotation.y = yaw + Math.PI; // 상자 모델의 앞면은 +z
      // 숨쉬기: 몸이 아주 조금 오르내리고 팔이 살짝 흔들린다
      v.body.position.y = Math.sin(time * 1.8 + n.id) * 0.012;
      v.arms[0].rotation.x = Math.sin(time * 1.4 + n.id) * 0.06;
      v.arms[1].rotation.x = -Math.sin(time * 1.4 + n.id) * 0.06;
    }
    for (const [id, v] of this.views) {
      if (seen.has(id)) continue;
      this.root.remove(v.root);
      this.views.delete(id);
    }
  }

  dispose(): void {
    this.root.parent?.remove(this.root);
    this.views.clear();
  }
}
