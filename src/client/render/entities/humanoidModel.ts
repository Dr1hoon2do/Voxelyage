/**
 * HumanoidModel — 사람 모양 엔티티(NPC)의 모델: 복셀 상자로 만든 몸통·머리·팔·다리가 관절로 이어져 움직인다.
 * 걸을 때 다리와 팔이 엇갈려 흔들리고 몸이 오르내리며, 서 있을 때는 숨 쉬듯 흔들린다. 머리는 엔티티의 headYaw 를 따라간다.
 * 색은 NPC 종류 정의(look)에서 온다.
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { NPC_KINDS } from '../../../shared/npc/kinds';
import { Npc } from '../../../shared/npc/npc';
import type { EntityModel } from './entityModel';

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

export class HumanoidModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private phase: number;
  /** 걸음 정도 0~1 (부드럽게) */
  private walk = 0;

  constructor(e: Entity) {
    const look = (e instanceof Npc ? NPC_KINDS[e.kind]?.look : undefined) ?? { skin: 0xd9a37a, shirt: 0x888888, pants: 0x444444 };
    this.phase = e.id;
    const body = this.body;
    this.root.add(body);
    this.legL = limb(body, look.pants, 0.22, 0.75, 0.26, -0.13, 0.75);
    this.legR = limb(body, look.pants, 0.22, 0.75, 0.26, 0.13, 0.75);
    box(body, look.shirt, 0.5, 0.6, 0.28, 0, 1.05, 0);
    this.armL = limb(body, look.shirt, 0.16, 0.58, 0.18, -0.33, 1.34);
    this.armR = limb(body, look.shirt, 0.16, 0.58, 0.18, 0.33, 1.34);
    box(this.armL, look.skin, 0.15, 0.12, 0.17, 0, -0.62, 0); // 손
    box(this.armR, look.skin, 0.15, 0.12, 0.17, 0, -0.62, 0);
    const head = this.head;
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
  }

  update(e: Entity, dt: number, time: number): void {
    // 걸음: 걷는 속력에 비례해 다리·팔이 엇갈려 흔들린다
    this.walk += (Math.min(1, e.speed / 1.1) - this.walk) * Math.min(1, dt * 8);
    this.phase += e.speed * 6.2 * dt;
    const swing = Math.sin(this.phase) * 0.75 * this.walk;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    const idle = Math.sin(time * 1.5 + e.id) * (1 - this.walk);
    this.armL.rotation.x = -swing * 0.8 + idle * 0.05;
    this.armR.rotation.x = swing * 0.8 - idle * 0.05;
    this.armL.rotation.z = -0.04 - idle * 0.015;
    this.armR.rotation.z = 0.04 + idle * 0.015;
    // 몸: 걸음마다 오르내리고, 서 있을 때는 숨 쉰다
    this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.05 * this.walk + Math.sin(time * 1.8 + e.id) * 0.01 * (1 - this.walk);
    this.body.rotation.z = Math.sin(this.phase) * 0.03 * this.walk;
    // 머리: 눈에 띈 플레이어를 따라간다
    this.head.rotation.y += (e.headYaw - this.head.rotation.y) * Math.min(1, dt * 10);
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
