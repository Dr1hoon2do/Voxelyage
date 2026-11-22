/**
 * NpcViews — NPC 를 복셀 사람 모양의 엔티티로 그린다. 위치·방향·걸음은 시뮬레이션(서버)의 NPC 가 정하고,
 * 여기서는 그 값대로 몸을 움직인다: 걸을 때 다리와 팔이 엇갈려 흔들리고 몸이 오르내리며,
 * 가까이 온 플레이어를 머리가 따라간다. 서 있을 때는 숨 쉬듯 몸이 조금 흔들린다.
 * 배 위의 NPC 는 배의 자세를 따라간다.
 */
import * as THREE from 'three';
import { NPC_KINDS } from '../../shared/npc/kinds';
import type { Npc } from '../../shared/npc/npc';
import type { Sim } from '../../shared/sim';

const BOX = new THREE.BoxGeometry(1, 1, 1);

function box(parent: THREE.Object3D, color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color }));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** 관절: 위쪽 끝을 축으로 돌도록, 안쪽 상자를 아래로 늘어뜨린 그룹 */
function limb(parent: THREE.Object3D, color: number, w: number, h: number, d: number, x: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  box(g, color, w, h, d, 0, -h / 2, 0);
  parent.add(g);
  return g;
}

interface View {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  phase: number;
  /** 보이는 방향 (부드럽게 따라간다) */
  yaw: number;
  /** 걸음 정도 0~1 (부드럽게) */
  walk: number;
  seeded: boolean;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class NpcViews {
  private readonly root = new THREE.Group();
  private readonly views = new Map<number, View>();
  private last = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  private make(n: Npc): View {
    const look = NPC_KINDS[n.kind]?.look ?? { skin: 0xd9a37a, shirt: 0x888888, pants: 0x444444 };
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const legL = limb(body, look.pants, 0.22, 0.75, 0.26, -0.13, 0.75);
    const legR = limb(body, look.pants, 0.22, 0.75, 0.26, 0.13, 0.75);
    box(body, look.shirt, 0.5, 0.6, 0.28, 0, 1.05, 0);
    const armL = limb(body, look.shirt, 0.16, 0.58, 0.18, -0.33, 1.34);
    const armR = limb(body, look.shirt, 0.16, 0.58, 0.18, 0.33, 1.34);
    box(armL, look.skin, 0.15, 0.12, 0.17, 0, -0.62, 0); // 손
    box(armR, look.skin, 0.15, 0.12, 0.17, 0, -0.62, 0);
    const head = new THREE.Group();
    head.position.set(0, 1.35, 0); // 목
    box(head, look.skin, 0.32, 0.32, 0.32, 0, 0.17, 0);
    box(head, 0x2a1d14, 0.34, 0.1, 0.34, 0, 0.3, -0.01); // 머리카락
    box(head, 0x1a1a1a, 0.05, 0.05, 0.02, -0.07, 0.19, 0.165); // 눈
    box(head, 0x1a1a1a, 0.05, 0.05, 0.02, 0.07, 0.19, 0.165);
    if (look.hat !== undefined) {
      box(head, look.hat, 0.5, 0.05, 0.5, 0, 0.36, 0);
      box(head, look.hat, 0.32, 0.14, 0.32, 0, 0.44, 0);
    }
    body.add(head);
    this.root.add(root);
    return { root, body, head, legL, legR, armL, armR, phase: n.id, yaw: n.yaw, walk: 0, seeded: false };
  }

  update(sim: Sim, time: number): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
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
      v.yaw = v.seeded ? v.yaw + wrap(yaw - v.yaw) * Math.min(1, dt * 12) : yaw;
      v.seeded = true;
      v.root.rotation.y = v.yaw + Math.PI; // 상자 모델의 앞면은 +z
      // 걸음: 걷는 속력에 비례해 다리·팔이 엇갈려 흔들린다
      const target = Math.min(1, n.speed / 1.1);
      v.walk += (target - v.walk) * Math.min(1, dt * 8);
      v.phase += n.speed * 6.2 * dt;
      const swing = Math.sin(v.phase) * 0.75 * v.walk;
      v.legL.rotation.x = swing;
      v.legR.rotation.x = -swing;
      const idle = Math.sin(time * 1.5 + n.id) * (1 - v.walk);
      v.armL.rotation.x = -swing * 0.8 + idle * 0.05;
      v.armR.rotation.x = swing * 0.8 - idle * 0.05;
      v.armL.rotation.z = -0.04 - idle * 0.015;
      v.armR.rotation.z = 0.04 + idle * 0.015;
      // 몸: 걸음마다 오르내리고, 서 있을 때는 숨 쉰다
      v.body.position.y = Math.abs(Math.sin(v.phase)) * 0.05 * v.walk + Math.sin(time * 1.8 + n.id) * 0.01 * (1 - v.walk);
      v.body.rotation.z = Math.sin(v.phase) * 0.03 * v.walk;
      // 머리: 눈에 띈 플레이어를 따라간다
      v.head.rotation.y += (n.headYaw - v.head.rotation.y) * Math.min(1, dt * 10);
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
